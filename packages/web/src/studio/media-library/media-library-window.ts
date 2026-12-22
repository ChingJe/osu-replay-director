/**
 * The media library window: every file of the library (linked and copied) as a row with its
 * kind, length, size, how the library holds it, who uses it and when it was last used, to sort,
 * filter, select (click, Ctrl, Shift) and act on (see `actions.ts`). It is opened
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
import { describeError } from '../../messages.ts';
import { formatBytes, plural } from '../../text-format.ts';
import type { ToastKind } from '../../messages.ts';
import { judgeLibrary, removeUnusedAssets } from '../../project/asset-keep.ts';
import type { KeepJudgement } from '../../project/asset-keep.ts';
import { onImportsChanged, runningImports } from '../../assets/import-jobs.ts';
import type { RemovalProject } from '../media/library-removal.ts';
import { relink } from '../media/media-links.ts';
import { openDialog } from '../../ui/dialog.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { Segmented } from '../../ui/segmented.ts';
import { runLibraryAction } from './actions.ts';
import { usedByCell } from './cells.ts';
import { confirmUnused } from './confirm.ts';
import { copyText, fileRow, headRow, selectedSize } from './rows.ts';
import {
  ACTION_RULES,
  actionState,
  actionTargets,
  afterHeaderBox,
  deleteKeyAction,
  firstDirection,
  libraryFiles,
  libraryTotals,
  rangeBetween,
  selectionOfShown,
  visibleFiles,
} from './model.ts';
import type {
  ActionContext,
  LibraryAction,
  LibraryFile,
  LibraryFilter,
  LibrarySortKey,
} from './model.ts';

export interface LibraryWindowOptions {
  /** The project files can be added to and removed from; null from the settings, where there is none. */
  readonly project: RemovalProject | null;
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
  /** What the main process judges of the files nothing saved uses; null when it could not be read. */
  #judgement: KeepJudgement | null = null;
  #selected = new Set<string>();
  /** Where a Shift+click starts from. */
  #anchor: string | null = null;
  /** The row the last click or key landed on: what Space ticks. */
  #focused: string | null = null;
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
    const again = (): void => {
      void refreshLinkStatus();
      this.#showKept();
    };
    window.addEventListener('focus', again);
    const timer = window.setInterval(again, LOOK_AGAIN_MS);
    this.#stops.push(() => {
      window.removeEventListener('focus', again);
      window.clearInterval(timer);
    });
    this.#list.addEventListener('mousedown', (event) => this.#press(event));
    this.#list.addEventListener('click', (event) => this.#tick(event));
    this.#list.addEventListener('dblclick', (event) => {
      if (event.target instanceof Element && event.target.closest('[data-library-file]') !== null) {
        if (event.target.closest('button') === null) void this.#run('add');
      }
    });
    this.#list.addEventListener('contextmenu', (event) => this.#menu(event));
    this.#list.addEventListener('keydown', (event) => {
      if (event.ctrlKey && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        this.#selected = new Set(this.#visible().map((file) => file.key));
        this.#showSelection();
      } else if (event.key === ' ' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        if (this.#focused !== null) this.#toggle(this.#focused);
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

  /** Reads who uses the files, and what is judged of those nothing saved uses; draws the rows. */
  async #readUsage(): Promise<void> {
    const [usage, judgement] = await Promise.allSettled([readUsage(), judgeLibrary()]);
    this.#usageProblem = usage.status === 'rejected';
    if (usage.status === 'fulfilled') this.#usage = usage.value;
    this.#judgement = judgement.status === 'fulfilled' ? judgement.value : null;
    this.#rebuild();
  }

  /** Makes the rows of the files the page knows and draws them. */
  #rebuild(): void {
    this.#files = libraryFiles(knownAssets().values(), this.#usage, linkStatus, this.#judgement);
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
      const judgement = await judgeLibrary();
      const { files } = judgement;
      // The list below and this removal are one judgement: show it as it is now.
      this.#judgement = judgement;
      this.#rebuild();
      if (files.length === 0) {
        const unsure = [...judgement.kept.values()].find((kept) => kept.note !== undefined);
        if (unsure?.note !== undefined) {
          this.say(`${unsure.note} No unused file is removed.`, 'error');
          return;
        }
        const recent = [...judgement.kept.values()].filter((kept) => kept.reason === 'recent');
        this.say(
          recent.length === 0
            ? 'No unused files.'
            : `No unused files to remove · ${plural(recent.length, 'file')} kept for a few minutes after being added`,
        );
        return;
      }
      if (!(await confirmUnused(files))) return;
      const removed = await removeUnusedAssets(files.map((file) => file.sha256));
      for (const file of files) forgetAsset(file.sha256);
      await refreshAssets();
      this.say(`Removed ${plural(removed, 'unused file')}`, 'success');
      await this.#readUsage();
    } catch (error) {
      this.say(describeError(error), 'error');
    } finally {
      button.disabled = false;
    }
  }

  /** A press in the list: sorts by a header, selects a row (Ctrl toggles, Shift extends), or clears. */
  #press(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('button[data-library-relink], input[type="checkbox"]') !== null)
      return;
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
    this.#focused = key;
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
      if (!event.ctrlKey) this.#selected.clear();
      for (const inRange of rangeBetween(keys, this.#anchor, key)) this.#selected.add(inRange);
    } else if (event.ctrlKey) {
      if (!this.#selected.delete(key)) this.#selected.add(key);
      this.#anchor = key;
    } else {
      this.#selected = new Set([key]);
      this.#anchor = key;
    }
    this.#showSelection();
  }

  /** Ticks or clears one row, as Ctrl+click does; its box shows it. */
  #toggle(key: string): void {
    if (!this.#selected.delete(key)) this.#selected.add(key);
    this.#anchor = key;
    this.#focused = key;
    this.#showSelection();
  }

  /**
   * A click on a box: a row's box ticks or clears that row (with Shift, the rows from the last one
   * clicked to this one are ticked too), the header's box ticks all the rows shown or clears them.
   * The boxes are the selection, not a second state: they are redrawn from it.
   */
  #tick(event: MouseEvent): void {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'checkbox') return;
    const keys = this.#visible().map((file) => file.key);
    if (event.target.hasAttribute('data-library-all')) {
      this.#selected = afterHeaderBox(this.#selected, keys);
      this.#showSelection();
      return;
    }
    const key = event.target.closest<HTMLElement>('[data-library-file]')?.dataset.libraryFile;
    if (key === undefined) return;
    if (event.shiftKey && this.#anchor !== null && keys.includes(this.#anchor)) {
      for (const inRange of rangeBetween(keys, this.#anchor, key)) this.#selected.add(inRange);
      this.#focused = key;
      this.#showSelection();
    } else this.#toggle(key);
  }

  /** Brings the "Kept 7 more min" of the rows up to date, and reads the judgement again once one ran out. */
  #showKept(): void {
    const now = Date.now();
    let ran = false;
    for (const file of this.#files) {
      if (file.keep?.kind === 'recent' && file.keep.untilMs <= now) ran = true;
    }
    if (ran) {
      this.#readUsageLater();
      return;
    }
    const cells = this.#list.querySelectorAll<HTMLElement>('[data-library-used]');
    const byKey = new Map(this.#files.map((file) => [file.key, file]));
    for (const cell of cells) {
      const file = byKey.get(cell.dataset.libraryUsed!);
      if (file?.keep?.kind !== 'recent' || this.#usageProblem) continue;
      const shown = usedByCell(file, now);
      cell.textContent = shown.text;
      if (shown.tip !== null) cell.dataset.tip = shown.tip;
    }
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
    // Only the rows shown stay selected (and focused): an action reaches what the user sees.
    this.#selected = selectionOfShown(this.#selected, rows);
    const shownKeys = new Set(rows.map((file) => file.key));
    if (this.#focused !== null && !shownKeys.has(this.#focused)) this.#focused = null;
    if (this.#anchor !== null && !shownKeys.has(this.#anchor)) this.#anchor = null;
    const now = Date.now();
    const copying = new Map(
      runningImports().flatMap((job) => (job.copyOf === null ? [] : [[job.copyOf, job] as const])),
    );
    this.#list.replaceChildren(
      headRow(this.#sort),
      ...(rows.length === 0
        ? [
            el('div', {
              class: 'library__empty',
              text:
                this.#files.length === 0 ? 'The library has no files yet.' : 'No matching files',
            }),
          ]
        : rows.map((file) =>
            fileRow(
              file,
              {
                selected: this.#selected.has(file.key),
                copying: copying.get(file.key),
                now,
                relink: (target) => void this.#relink(target),
              },
              this.#usageProblem,
            ),
          )),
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
      const check = row.querySelector<HTMLInputElement>('input[data-library-check]');
      if (check !== null) check.checked = on;
    }
    const all = this.#list.querySelector<HTMLInputElement>('input[data-library-all]');
    if (all !== null) {
      const shown = this.#visible();
      const ticked = shown.filter((file) => this.#selected.has(file.key)).length;
      all.disabled = shown.length === 0;
      all.checked = shown.length > 0 && ticked === shown.length;
      all.indeterminate = ticked > 0 && ticked < shown.length;
    }
    const selected = this.#selection();
    const context = this.#context();
    for (const [action, button] of this.#tools) {
      const { enabled, tip } = actionState(action, selected, context);
      button.setAttribute('aria-disabled', String(!enabled));
      button.dataset.tip = tip;
    }
    const totals = libraryTotals(this.#files);
    this.#totals.textContent = `${plural(totals.files, 'file')} · ${formatBytes(totals.bytes)} in the library${
      selected.length === 0 ? '' : ` · ${selected.length} selected (${selectedSize(selected)})`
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
}

/** Who uses each file that something names. */
function readUsage(): Promise<AssetUsage[]> {
  return call('assets.usage', { sha256: null, places: false });
}
