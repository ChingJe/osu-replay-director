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
  knownAssets,
  linkStatus,
  onAssetsChanged,
  refreshAssets,
  refreshLinkStatus,
} from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import { call, onEvent } from '../../ipc.ts';
import { formatBytes, plural } from '../../text-format.ts';
import { baseName } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { judgeLibrary } from '../../project/asset-keep.ts';
import type { KeepJudgement } from '../../project/asset-keep.ts';
import { onImportsChanged, runningImports } from '../../assets/import-jobs.ts';
import type { RemovalProject } from '../media/library-removal.ts';
import { relink } from '../media/media-links.ts';
import { openDialog } from '../../ui/dialog.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { keepingFocus } from '../../ui/keep-focus.ts';
import { rowKey } from '../../ui/list-keys.ts';
import { ListSelection, nearestKept } from '../../ui/list-selection.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { Segmented } from '../../ui/segmented.ts';
import { runLibraryAction } from './actions.ts';
import { usedByCell } from './cells.ts';
import { removeUnusedFiles } from './remove-unused.ts';
import { copyText, fileRow, headRow, selectedSize } from './rows.ts';
import {
  ACTION_RULES,
  actionState,
  actionTargets,
  deleteKeyAction,
  firstDirection,
  libraryFiles,
  libraryTotals,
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
    attrs: { tabindex: '-1', 'data-library-list': '', role: 'grid' },
  });
  readonly #status = el('span', {
    class: 'library__status',
    attrs: { 'data-library-status': '', role: 'status' },
  });
  readonly #totals = el('span', {
    class: 'library__totals',
    attrs: { 'data-library-totals': '' },
  });
  readonly #clear = el('button', {
    class: 'btn btn--sm btn--ghost library__clear',
    text: 'Clear',
    attrs: {
      type: 'button',
      'data-action': 'clear-selection',
      'data-tip': 'Select nothing',
      hidden: '',
    },
  });
  readonly #shown = el('span', { class: 'faint', attrs: { 'data-library-shown': '' } });
  readonly #tools = new Map<LibraryAction, HTMLButtonElement>();
  #files: LibraryFile[] = [];
  /** The folder of the files is on a drive that is away: what is listed says nothing of them. */
  #away = false;
  #closed = false;
  #usageProblem = false;
  #usage: AssetUsage[] = [];
  /** What the main process judges of the files nothing saved uses; null when it could not be read. */
  #judgement: KeepJudgement | null = null;
  readonly #selected = new ListSelection();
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
        this.#closed = true;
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
        'data-tip':
          'Moves files no project, layout preset, thumbnail or queued export uses to the trash',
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
    this.#clear.addEventListener('click', () => {
      this.#selected.clear();
      this.#showSelection();
    });
    dialog.footer.append(this.#totals, this.#clear, this.#status, close);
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
      onEvent(window.ord, 'library.problemChanged', () => void this.#load()),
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
      if (!(event.target instanceof Element) || event.target.closest('button, input') !== null)
        return;
      const row = event.target.closest<HTMLElement>('[data-library-file]');
      if (row === null) return;
      const several = event.shiftKey || event.ctrlKey;
      void this.#run('add', several ? this.#selection() : this.#filesOf(row));
    });
    this.#list.addEventListener('contextmenu', (event) => this.#menu(event));
    this.#list.addEventListener('keydown', (event) => this.#key(event));
    this.#list.addEventListener('focusin', (event) => {
      const key = (event.target as HTMLElement).dataset.libraryFile;
      if (key === undefined) return;
      this.#selected.moveCursor(key);
      this.#placeTabStop();
    });
  }

  #key(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (target.dataset.libraryFile !== undefined) this.#rowKey(event, target);
    if (event.defaultPrevented) return;
    if (event.ctrlKey && event.key.toLowerCase() === 'a') {
      this.#selected.setAll(this.#visibleKeys());
      this.#showSelection();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      void this.#run(deleteKeyAction(this.#selection()));
    } else if (target === this.#list && !event.altKey && /^Arrow(Up|Down)$/.test(event.key)) {
      this.#tabStop()?.focus();
    } else return;
    event.preventDefault();
  }

  #rowKey(event: KeyboardEvent, row: HTMLElement): void {
    const key = row.dataset.libraryFile!;
    rowKey(event, row, {
      rows: () => this.#rows(),
      choose: () => {
        if (event.key === ' ') this.#selected.toggle(key);
        else if (!this.#selected.has(key)) this.#selected.only(key);
        this.#showSelection();
        if (event.key === 'Enter' && !event.repeat) void this.#run('add');
      },
      arrive: (next) => {
        this.#selected.step(key, next.dataset.libraryFile!, this.#visibleKeys(), event);
        this.#showSelection();
      },
    });
  }

  #rows(): HTMLElement[] {
    return [...this.#list.querySelectorAll<HTMLElement>('[data-library-file]')];
  }

  #rowOf(key: string | null): HTMLElement | undefined {
    return this.#rows().find((row) => row.dataset.libraryFile === key);
  }

  /** The one row Tab goes to. */
  #tabStop(): HTMLElement | undefined {
    return this.#rowOf(this.#selected.cursor) ?? this.#rows()[0];
  }

  #focusCursor(): void {
    (this.#tabStop() ?? this.#list).focus({ preventScroll: true });
  }

  #placeTabStop(): void {
    const stop = this.#tabStop();
    for (const row of this.#rows()) row.setAttribute('tabindex', row === stop ? '0' : '-1');
  }

  async #load(): Promise<void> {
    void this.#readAway();
    await refreshAssets();
    await this.#readUsage();
  }

  async #readAway(): Promise<void> {
    const away = await filesAway();
    if (this.#closed || away === this.#away) return;
    this.#away = away;
    this.#draw();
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

  #visibleKeys(): string[] {
    return this.#visible().map((file) => file.key);
  }

  #selection(): LibraryFile[] {
    return this.#files.filter((file) => this.#selected.has(file.key));
  }

  #filesOf(row: HTMLElement): LibraryFile[] {
    return this.#files.filter((file) => file.key === row.dataset.libraryFile);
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

  async #run(action: LibraryAction, files = this.#selection()): Promise<void> {
    const targets = actionTargets(action, files, this.#context());
    if (targets.length === 0) return;
    const fromList = this.#list.contains(document.activeElement);
    await runLibraryAction(
      { project: this.#options.project, say: (message, kind) => this.say(message, kind) },
      action,
      targets,
      files.length - targets.length,
    );
    // A question closed gives the focus back to the row it was asked from, which may be drawn again
    // or gone by then.
    const taken = document.activeElement?.closest('button, input, [data-library-file]') != null;
    // Before the reading: once it is awaited, the focus may have been moved elsewhere on purpose.
    if (fromList && !taken) this.#focusCursor();
    await this.#readUsage();
  }

  async #removeUnused(button: HTMLButtonElement): Promise<void> {
    const focused = document.activeElement === button;
    button.disabled = true;
    await removeUnusedFiles({
      say: (message, kind) => this.say(message, kind),
      judged: (judgement) => {
        this.#judgement = judgement;
        this.#rebuild();
      },
      readUsage: () => void this.#readUsage(),
    });
    button.disabled = false;
    // Switched off, the button lost the focus to the page.
    if (focused && document.activeElement === document.body) button.focus();
  }

  /** A press in the list: sorts by a header, or selects a row (Ctrl toggles, Shift extends). */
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
    if (row === null) return;
    const key = row.dataset.libraryFile!;
    if (event.button === 2) this.#selected.pressForMenu(key);
    else this.#selected.press(key, this.#visibleKeys(), event);
    this.#showSelection();
  }

  /**
   * A click on a box: a row's box ticks or clears that row (with Shift, the rows from the last one
   * clicked to this one are ticked too), the header's box ticks all the rows shown or clears them.
   * The boxes are the selection, not a second state: they are redrawn from it.
   */
  #tick(event: MouseEvent): void {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'checkbox') return;
    if (event.target.hasAttribute('data-library-all')) {
      this.#selected.tickAll(this.#visibleKeys());
      this.#showSelection();
      return;
    }
    const key = event.target.closest<HTMLElement>('[data-library-file]')?.dataset.libraryFile;
    if (key === undefined) return;
    this.#selected.tick(key, this.#visibleKeys(), event.shiftKey);
    this.#showSelection();
    this.#rowOf(key)?.focus({ preventScroll: true });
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
        run: () => {
          this.#focusCursor();
          void this.#run(action);
        },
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
                run: () => {
                  this.#focusCursor();
                  void this.#relink(only);
                },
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
    const hadFocus = this.#list.contains(document.activeElement);
    const before = this.#rows().map((row) => row.dataset.libraryFile!);
    const { cursor } = this.#selected;
    keepingFocus(this.#list, () => this.#drawRows());
    if (cursor !== null && this.#selected.cursor === null) {
      const near = nearestKept(before, new Set(this.#visibleKeys()), cursor);
      if (near !== undefined) this.#selected.moveCursor(near);
    }
    this.#placeTabStop();
    if (hadFocus && !this.#list.contains(document.activeElement)) this.#focusCursor();
  }

  #drawRows(): void {
    const rows = this.#visible();
    // Only the rows shown stay selected (and focused): an action reaches what the user sees.
    this.#selected.keepShown(rows.map((file) => file.key));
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
              text: this.#emptyText(),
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

  #emptyText(): string {
    if (this.#away) return 'Your media files cannot be read while their folder is away.';
    return this.#files.length === 0 ? 'The library has no files yet.' : 'No matching files';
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
      const shown = this.#visibleKeys();
      all.disabled = shown.length === 0;
      Object.assign(all, this.#selected.boxOf(shown));
    }
    const selected = this.#selection();
    const context = this.#context();
    for (const [action, button] of this.#tools) {
      const { enabled, tip } = actionState(action, selected, context);
      button.setAttribute('aria-disabled', String(!enabled));
      button.dataset.tip = tip;
    }
    if (selected.length === 0 && document.activeElement === this.#clear)
      this.#list.focus({ preventScroll: true });
    this.#clear.hidden = selected.length === 0;
    this.#totals.hidden = this.#away;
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

async function filesAway(): Promise<boolean> {
  const problem = await call('library.problem', {}).catch(() => null);
  return (
    problem?.kind === 'folderAway' && problem.away.some((folder) => baseName(folder) === 'assets')
  );
}

/** Who uses each file that something names. */
function readUsage(): Promise<AssetUsage[]> {
  return call('assets.usage', { sha256: null, places: false });
}
