/**
 * The media library window: every file of the library (linked and copied) as a row with its
 * kind, length, size, how the library holds it, who uses it and when it was last used, to sort,
 * filter, select (click, Ctrl/Cmd, Shift) and act on (see `library-actions.ts`). It is opened
 * from the studio's Media tab, with the project the files can be added to, and from the
 * settings, with none. Who uses a file is read from the projects' and layout presets' files
 * (`assets.usage`) when the window opens and again whenever they change.
 */

import type { AssetUsage } from '@ord/core';
import {
  forgetAsset,
  knownAssets,
  linkStatus,
  onAssetsChanged,
  refreshAssets,
  refreshLinkStatus,
} from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import { call, onEvent } from '../../ipc.ts';
import { countOf, describeError, formatBytes } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { removeUnusedAssets, unusedAssets } from '../../project/asset-keep.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { onImportsChanged, runningImports } from '../media/import/import-jobs.ts';
import { relink } from '../media/media-links.ts';
import { assetThumbnail } from '../../ui/asset-chooser.ts';
import { openDialog } from '../../ui/dialog.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { Segmented } from '../../ui/segmented.ts';
import { formatLength } from '../../ui/time-format.ts';
import { runLibraryAction } from './library-actions.ts';
import { confirmUnused } from './library-confirm.ts';
import {
  ACTION_RULES,
  actionState,
  actionTargets,
  deleteKeyAction,
  firstDirection,
  libraryFiles,
  libraryTotals,
  usedByText,
  usedByTip,
  visibleFiles,
} from './library-model.ts';
import type {
  ActionContext,
  LibraryAction,
  LibraryFile,
  LibraryFilter,
  LibrarySortKey,
} from './library-model.ts';

export interface LibraryWindowOptions {
  /** The project files can be added to; null from the settings, where there is none. */
  readonly project: { readonly state: StudioState } | null;
}

const ACTIONS: readonly { action: LibraryAction; icon: IconName }[] = [
  { action: 'add', icon: 'plus' },
  { action: 'copy', icon: 'copy' },
  { action: 'unlink', icon: 'unlink' },
  { action: 'delete', icon: 'trash-2' },
  { action: 'show', icon: 'folder-open' },
];

const FILTERS: readonly { value: LibraryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'video', label: 'Video' },
  { value: 'picture', label: 'Picture' },
  { value: 'sound', label: 'Sound' },
];

const COLUMNS: readonly { key: LibrarySortKey | null; label: string; right?: boolean }[] = [
  { key: null, label: '' },
  { key: 'name', label: 'Name' },
  { key: 'type', label: 'Type' },
  { key: null, label: 'Length', right: true },
  { key: 'size', label: 'Size', right: true },
  { key: null, label: 'Storage' },
  { key: null, label: 'Used by' },
  { key: 'last', label: 'Last used' },
];

const KIND_LABEL = { video: 'Video', picture: 'Picture', sound: 'Sound' } as const;

const STORAGE_TIP = {
  linked: 'Linked: the library points to the original file. No disk space is used.',
  copied: 'Copied: a private copy in the library.',
  converted: 'Converted: made from another format on import',
} as const;

/** `2026-11-15`, in this computer's time. */
function dayOf(ms: number): string {
  const date = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** What a linked file's storage cell says while it is copied into the library. */
function copyText(ratio: number | null): string {
  return `Copying${ratio === null ? '…' : ` ${Math.round(ratio * 100)}%`}`;
}

/** How often the state of the linked originals is asked again while the window is open, ms. */
const LOOK_AGAIN_MS = 5000;

let opened = false;

/** Opens the window (one at a time). */
export function openMediaLibrary(options: LibraryWindowOptions): void {
  if (opened) return;
  opened = true;
  try {
    new LibraryWindow(options);
  } catch (error) {
    // A window that could not be made must not keep the next one from opening.
    opened = false;
    throw error;
  }
}

class LibraryWindow {
  readonly #options: LibraryWindowOptions;
  readonly #stops: (() => void)[] = [];
  readonly #list = el('div', {
    class: 'library__list',
    attrs: { tabindex: '0', 'data-library-list': '', role: 'grid' },
  });
  readonly #status = el('span', {
    class: 'library__status',
    attrs: { 'data-library-status': '', role: 'status' },
  });
  readonly #totals = el('span', { attrs: { 'data-library-totals': '' } });
  readonly #shown = el('span', { class: 'faint', attrs: { 'data-library-shown': '' } });
  readonly #tools = new Map<LibraryAction, HTMLButtonElement>();
  #files: LibraryFile[] = [];
  #usageProblem = false;
  #usage: AssetUsage[] = [];
  #selected = new Set<string>();
  #anchor: string | null = null;
  #filter: LibraryFilter = 'all';
  #search = '';
  #sort: { key: LibrarySortKey; direction: 1 | -1 } = { key: 'last', direction: -1 };
  #usageTimer = 0;

  constructor(options: LibraryWindowOptions) {
    this.#options = options;
    const dialog = openDialog({
      title: 'Media library',
      name: 'media-library',
      size: 'xl',
      onClose: () => {
        window.clearTimeout(this.#usageTimer);
        for (const stop of this.#stops) stop();
        opened = false;
      },
    });
    const search = el('input', {
      attrs: {
        type: 'search',
        placeholder: 'Search',
        spellcheck: 'false',
        'aria-label': 'Search files',
        'data-library-search': '',
      },
    });
    search.addEventListener('input', () => {
      this.#search = search.value;
      this.#draw();
    });
    const unused = el('button', {
      class: 'btn btn--sm',
      text: 'Remove unused files…',
      attrs: {
        type: 'button',
        'data-library-unused': '',
        'data-tip': 'Deletes files no project, layout preset, thumbnail or queued export uses',
      },
    });
    unused.addEventListener('click', () => void this.#removeUnused(unused));
    const filter = new Segmented<LibraryFilter>({
      label: 'Kind of file',
      name: 'library-filter',
      options: FILTERS,
      value: 'all',
      onChange: (value) => {
        this.#filter = value;
        this.#draw();
      },
    });
    dialog.body.append(
      el('div', { class: 'library__tools' }, [
        ...ACTIONS.flatMap(({ action, icon: name }) => [
          this.#toolButton(action, name),
          ...(action === 'delete' ? [el('span', { class: 'library__divider' })] : []),
        ]),
      ]),
      el('div', { class: 'library__tools library__tools--filter' }, [
        el('label', { class: 'input input--sm library__search' }, [icon('search', 'sm'), search]),
        filter.element,
        this.#shown,
        el('span', { class: 'library__spacer' }),
        unused,
      ]),
      this.#list,
    );
    const close = el('button', {
      class: 'btn',
      text: 'Close',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    close.addEventListener('click', dialog.close);
    dialog.footer.append(this.#totals, this.#status, close);
    this.#wire();
    void this.#load().then(() => this.#list.focus());
  }

  #toolButton(action: LibraryAction, name: IconName): HTMLButtonElement {
    const button = el(
      'button',
      {
        class: 'btn btn--sm',
        attrs: { type: 'button', 'data-library-action': action },
      },
      [icon(name, 'sm'), ACTION_RULES[action].label],
    );
    button.addEventListener('click', () => void this.#run(action));
    this.#tools.set(action, button);
    return button;
  }

  /** Listens for what changes the rows: the library's files, the imports, the projects and layout presets. */
  #wire(): void {
    this.#stops.push(
      onAssetsChanged(() => this.#rebuild()),
      onImportsChanged((change) => (change === 'list' ? this.#draw() : this.#showProgress())),
      onEvent(window.ord, 'projects.changed', () => this.#readUsageLater()),
      onEvent(window.ord, 'layoutPresets.changed', () => this.#readUsageLater()),
    );
    // A drive that was unplugged shows as offline when the window gets the focus, and every few seconds.
    const again = (): void => void refreshLinkStatus();
    window.addEventListener('focus', again);
    const timer = window.setInterval(again, LOOK_AGAIN_MS);
    this.#stops.push(() => {
      window.removeEventListener('focus', again);
      window.clearInterval(timer);
    });
    this.#list.addEventListener('mousedown', (event) => this.#press(event));
    this.#list.addEventListener('dblclick', (event) => {
      if (event.target instanceof Element && event.target.closest('[data-library-file]') !== null) {
        if (event.target.closest('button') === null) void this.#run('add');
      }
    });
    this.#list.addEventListener('contextmenu', (event) => this.#menu(event));
    this.#list.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        this.#selected = new Set(this.#visible().map((file) => file.key));
        this.#showSelection();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        void this.#run(deleteKeyAction(this.#selection()));
      }
    });
  }

  async #load(): Promise<void> {
    await refreshAssets();
    await this.#readUsage();
  }

  #readUsageLater(): void {
    window.clearTimeout(this.#usageTimer);
    this.#usageTimer = window.setTimeout(() => void this.#readUsage(), 250);
  }

  /** Reads who uses the files again and draws the rows. */
  async #readUsage(): Promise<void> {
    try {
      this.#usage = await readUsage();
      this.#usageProblem = false;
    } catch {
      this.#usageProblem = true;
    }
    this.#rebuild();
  }

  /** Makes the rows of the files the page knows and draws them. */
  #rebuild(): void {
    this.#files = libraryFiles(knownAssets().values(), this.#usage, linkStatus);
    const keys = new Set(this.#files.map((file) => file.key));
    this.#selected = new Set([...this.#selected].filter((key) => keys.has(key)));
    this.#draw();
  }

  #visible(): LibraryFile[] {
    return visibleFiles(this.#files, {
      filter: this.#filter,
      search: this.#search,
      key: this.#sort.key,
      direction: this.#sort.direction,
    });
  }

  #selection(): LibraryFile[] {
    return this.#files.filter((file) => this.#selected.has(file.key));
  }

  #context(): ActionContext {
    return {
      canAdd: this.#options.project !== null,
      copying: new Set(
        runningImports().flatMap((job) => (job.copyOf === null ? [] : [job.copyOf])),
      ),
    };
  }

  say(message: string, kind: ToastKind = 'info'): void {
    this.#status.textContent = message;
    this.#status.dataset.kind = kind;
  }

  async #run(action: LibraryAction): Promise<void> {
    const selected = this.#selection();
    const targets = actionTargets(action, selected, this.#context());
    if (targets.length === 0) return;
    await runLibraryAction(
      { project: this.#options.project, say: (message, kind) => this.say(message, kind) },
      action,
      targets,
      selected.length - targets.length,
    );
    await this.#readUsage();
  }

  /** "Remove unused files…": lists exactly what would go, and removes just those once confirmed. */
  async #removeUnused(button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    try {
      const files = await unusedAssets();
      if (files.length === 0) {
        this.say('Every file is in use.');
        return;
      }
      if (!(await confirmUnused(files))) return;
      const removed = await removeUnusedAssets(files.map((file) => file.sha256));
      for (const file of files) forgetAsset(file.sha256);
      await refreshAssets();
      this.say(`Removed ${countOf(removed, 'unused file')}`, 'success');
      await this.#readUsage();
    } catch (error) {
      this.say(describeError(error), 'error');
    } finally {
      button.disabled = false;
    }
  }

  /** A press in the list: sorts by a header, selects a row (Ctrl/Cmd toggles, Shift extends), or clears. */
  #press(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('button[data-library-relink]') !== null) return;
    const head = event.target.closest<HTMLElement>('[data-library-sort]');
    if (head !== null) {
      const key = head.dataset.librarySort as LibrarySortKey;
      this.#sort =
        this.#sort.key === key
          ? { key, direction: this.#sort.direction === 1 ? -1 : 1 }
          : { key, direction: firstDirection(key) };
      this.#draw();
      return;
    }
    const row = event.target.closest<HTMLElement>('[data-library-file]');
    if (row === null) {
      if (event.button === 0 && event.target.closest('.library__head') === null) {
        this.#selected.clear();
        this.#showSelection();
      }
      return;
    }
    const key = row.dataset.libraryFile!;
    if (event.button === 2) {
      if (!this.#selected.has(key)) {
        this.#selected = new Set([key]);
        this.#anchor = key;
        this.#showSelection();
      }
      return;
    }
    const keys = this.#visible().map((file) => file.key);
    if (event.shiftKey && this.#anchor !== null && keys.includes(this.#anchor)) {
      const [from, to] = [keys.indexOf(this.#anchor), keys.indexOf(key)].sort((a, b) => a - b);
      if (!(event.ctrlKey || event.metaKey)) this.#selected.clear();
      for (const inRange of keys.slice(from, to! + 1)) this.#selected.add(inRange);
    } else if (event.ctrlKey || event.metaKey) {
      if (!this.#selected.delete(key)) this.#selected.add(key);
      this.#anchor = key;
    } else {
      this.#selected = new Set([key]);
      this.#anchor = key;
    }
    this.#showSelection();
  }

  #menu(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const row = event.target.closest<HTMLElement>('[data-library-file]');
    if (row === null) return;
    event.preventDefault();
    const selected = this.#selection();
    const context = this.#context();
    const item = (action: LibraryAction, name: IconName, note?: string): DropdownItem => {
      const { count, enabled } = actionState(action, selected, context);
      return {
        name: action,
        label: `${ACTION_RULES[action].label}${enabled && count < selected.length ? ` (${count})` : ''}`,
        icon: name,
        disabled: !enabled,
        ...(note === undefined ? {} : { note }),
        run: () => void this.#run(action),
      };
    };
    const [only] = selected;
    openContextMenu(
      [
        item('add', 'plus'),
        item('copy', 'copy'),
        item('unlink', 'unlink'),
        item('delete', 'trash-2', 'Del'),
        item('show', 'folder-open'),
        ...(selected.length === 1 && only?.offline === true
          ? [
              {
                name: 'relink',
                label: 'Relink…',
                icon: 'link' as const,
                run: () => void this.#relink(only),
              },
            ]
          : []),
      ],
      event.clientX,
      event.clientY,
      this.#list,
    );
  }

  async #relink(file: LibraryFile): Promise<void> {
    await relink({ toast: (message, kind) => this.say(message, kind) }, file.key, file.name);
    await refreshAssets();
  }

  #draw(): void {
    const rows = this.#visible();
    const head = el(
      'div',
      { class: 'library__row library__head', attrs: { role: 'row' } },
      COLUMNS.map((column) => {
        const sorted = column.key !== null && this.#sort.key === column.key;
        const cell = el(
          'div',
          {
            class: `library__cell${column.right === true ? ' library__cell--right' : ''}${column.key === null ? '' : ' library__sort'}`,
            attrs: {
              role: 'columnheader',
              ...(column.key === null ? {} : { 'data-library-sort': column.key }),
              ...(column.key === null
                ? {}
                : {
                    'aria-sort': sorted
                      ? this.#sort.direction === 1
                        ? 'ascending'
                        : 'descending'
                      : 'none',
                  }),
            },
          },
          [
            column.label,
            sorted ? icon(this.#sort.direction === 1 ? 'chevron-up' : 'chevron-down', 'sm') : null,
          ],
        );
        return cell;
      }),
    );
    this.#list.replaceChildren(
      head,
      ...(rows.length === 0
        ? [
            el('div', {
              class: 'library__empty',
              text:
                this.#files.length === 0 ? 'The library has no files yet.' : 'No matching files',
            }),
          ]
        : rows.map((file) => this.#row(file))),
    );
    this.#shown.textContent =
      rows.length === this.#files.length ? '' : `${rows.length} of ${this.#files.length} shown`;
    this.#showSelection();
  }

  /**
   * Marks the selected rows and brings the buttons and the totals up to date. The rows are not
   * drawn again: a double-click needs the row the first click landed on to still be there.
   */
  #showSelection(): void {
    for (const row of this.#list.querySelectorAll<HTMLElement>('[data-library-file]')) {
      const on = this.#selected.has(row.dataset.libraryFile!);
      row.classList.toggle('is-selected', on);
      row.setAttribute('aria-selected', String(on));
    }
    const selected = this.#selection();
    const context = this.#context();
    for (const [action, button] of this.#tools) {
      const { enabled, tip } = actionState(action, selected, context);
      button.setAttribute('aria-disabled', String(!enabled));
      button.dataset.tip = tip;
    }
    const totals = libraryTotals(this.#files);
    this.#totals.textContent = `${countOf(totals.files, 'file')} · ${formatBytes(totals.bytes)} in the library${
      selected.length === 0
        ? ''
        : ` · ${selected.length} selected (${formatBytes(selected.reduce((sum, file) => sum + file.onDisk, 0))})`
    }`;
  }

  /** Moves the "Copying 40%" of the rows as the jobs report, without drawing the rows again. */
  #showProgress(): void {
    for (const job of runningImports()) {
      if (job.copyOf === null) continue;
      const span = [...this.#list.querySelectorAll('[data-library-progress]')].find(
        (node) => node.getAttribute('data-library-progress') === job.copyOf,
      );
      if (span !== undefined) span.textContent = copyText(job.ratio);
    }
  }

  #row(file: LibraryFile): HTMLElement {
    const thumb = el('div', { class: 'library__thumb', attrs: { 'aria-hidden': 'true' } });
    if (file.offline) thumb.classList.add('library__thumb--offline');
    thumb.append(file.offline ? icon('film', 'sm') : assetThumbnail(file.key));
    const used = usedByText(file);
    const copying = runningImports().find((job) => job.copyOf === file.key);
    const storage: (HTMLElement | string)[] = [];
    if (copying !== undefined) {
      storage.push(
        el('span', {
          class: 'library__progress',
          text: copyText(copying.ratio),
          attrs: { 'data-library-progress': file.key },
        }),
      );
    } else if (file.offline) {
      const button = el('button', {
        class: 'btn btn--sm',
        text: 'Relink…',
        attrs: {
          type: 'button',
          'data-library-relink': file.key,
          'data-tip': 'Point the link to the file’s new place',
        },
      });
      button.addEventListener('click', () => void this.#relink(file));
      storage.push(
        el('span', {
          class: 'library__badge library__badge--offline',
          text: 'Offline',
          attrs: {
            'data-tip': `Offline: the original is missing${file.path === null ? '' : ` at ${file.path}`}`,
          },
        }),
        button,
      );
    } else {
      storage.push(
        el('span', {
          class: 'library__badge',
          text: file.storage,
          attrs: {
            'data-tip':
              STORAGE_TIP[file.storage] +
              (file.convertedFrom === null ? '' : ` (${file.convertedFrom})`) +
              (file.storage === 'linked' && file.copied ? ' The library also holds a copy.' : ''),
          },
        }),
      );
    }
    return el(
      'div',
      {
        class: `library__row library__file${this.#selected.has(file.key) ? ' is-selected' : ''}`,
        attrs: {
          role: 'row',
          'aria-selected': String(this.#selected.has(file.key)),
          'data-library-file': file.key,
          'data-storage': file.storage,
          'data-offline': String(file.offline),
        },
      },
      [
        el('div', { class: 'library__cell library__cell--thumb' }, [thumb]),
        el('div', {
          class: 'library__cell library__name',
          text: file.name,
          attrs: file.path === null ? {} : { 'data-tip': file.path },
        }),
        el('div', { class: 'library__cell library__muted', text: KIND_LABEL[file.kind] }),
        el('div', {
          class: 'library__cell library__cell--right library__num',
          text: file.lengthMs === null ? '—' : formatLength(file.lengthMs / 1000),
        }),
        el('div', {
          class: 'library__cell library__cell--right library__num',
          text: formatBytes(file.onDisk),
          attrs:
            file.storage === 'linked' && !file.copied
              ? { 'data-tip': `The original is ${formatBytes(file.bytes)}` }
              : {},
        }),
        el('div', { class: 'library__cell library__storage' }, storage),
        el('div', {
          class: `library__cell${used === null ? ' library__muted' : ''}`,
          text: this.#usageProblem ? '—' : (used ?? 'Unused'),
          attrs: used === null ? {} : { 'data-tip': usedByTip(file) },
        }),
        el('div', {
          class: 'library__cell library__num library__muted',
          text: file.lastUsedMs > 0 ? dayOf(file.lastUsedMs) : '—',
        }),
      ],
    );
  }
}

/** Who uses each file that something names. */
function readUsage(): Promise<AssetUsage[]> {
  return call('assets.usage', { sha256: null, places: false });
}
