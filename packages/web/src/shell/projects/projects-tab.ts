import { playKeyOf, shapeOfVersion } from '@ord/core';
import type { ProjectSummary } from '@ord/core';
import { el } from '../../dom.ts';
import { beatmapSetFileUrl } from '../../library/files.ts';
import type { LibraryIndex } from '../../library/library-index.ts';
import { shortcutLabel } from '../../keys/shortcuts.ts';
import { plural } from '../../text-format.ts';
import { ago } from '../../time-ago.ts';
import { attachDropdown, keepingOpenMenu, openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { keepingFocus } from '../../ui/keep-focus.ts';
import { rowKey } from '../../ui/list-keys.ts';
import { ListSelection } from '../../ui/list-selection.ts';
import { isFolded, takeRevealed, toggleFolded, unfold } from './project-groups.ts';
import { ProjectPictures } from './project-pictures.ts';
import { pickBox, unreadableRow, versionRow } from './project-rows.ts';
import { groupProjects, playOfProject, versionTag } from './projects-model.ts';
import type { PlayGroup } from './projects-model.ts';

export interface ProjectsTabOptions {
  /** The library as listed now (the beatmaps and replays the projects were made for). */
  index(): Pick<LibraryIndex, 'sets' | 'replays'>;
  /** Opens the project in the studio (its beatmap is in the library). */
  onOpen(project: ProjectSummary): void;
  /** The items of a project's menu (also its right-click menu). */
  menu(project: ProjectSummary): DropdownItem[];
  /** One project was selected in place of all others; null: nothing is selected any more. */
  onSelect(id: string | null): void;
  onExport(projects: readonly ProjectSummary[]): void;
  onDelete(projects: readonly ProjectSummary[]): void;
  /** The "Import project…" button. */
  onImport(): void;
}

const versionsText = (count: number): string => plural(count, 'version');

function barButton(
  action: string,
  name: IconName | null,
  label: string,
  tip: string,
  run: () => void,
): HTMLButtonElement {
  const button = el(
    'button',
    {
      class: `btn btn--sm${name === null ? ' btn--ghost' : ''}`,
      attrs: { type: 'button', 'data-action': action, 'data-tip': tip },
    },
    [name === null ? null : icon(name, 'sm'), label],
  );
  button.addEventListener('click', run);
  return button;
}

/** In place of the list. `away`: their folder, to be named; null when it is named elsewhere. */
export interface ProjectsAway {
  readonly away: string | null;
}

function awayNote(folder: string | null): HTMLElement {
  return el('div', { class: 'list-empty project-empty' }, [
    el('div', { class: 'empty__icon' }, [icon('folder-open')]),
    el('span', {
      text: 'Your projects cannot be read while the folder of your projects is away.',
    }),
    folder === null ? null : el('span', { class: 'mono', text: folder }),
  ]);
}

const readable = (project: ProjectSummary): boolean => !project.damaged && project.meta !== null;

/** The key still in `kept` nearest after the row `gone` (null: the last one lost), else before it. */
function nearestKept(
  before: readonly string[],
  kept: ReadonlySet<string>,
  gone: string | null,
): string | undefined {
  const at = gone === null ? before.findLastIndex((key) => !kept.has(key)) : before.indexOf(gone);
  if (at < 0) return undefined;
  const isKept = (key: string): boolean => kept.has(key);
  return before.slice(at).find(isKept) ?? before.slice(0, at).findLast(isKept);
}

export class ProjectsTab {
  readonly element: HTMLElement;
  private readonly options: ProjectsTabOptions;
  private readonly count: HTMLElement;
  private readonly list: HTMLElement;
  private readonly all = pickBox('data-project-all', 'Select all projects shown', true);
  private readonly bar: HTMLElement;
  private readonly exportButton: HTMLButtonElement;
  private readonly pictures: ProjectPictures;
  private readonly selection = new ListSelection();
  private projects: readonly ProjectSummary[] | ProjectsAway | null = null;
  /** The projects listed, in the order of the rows; those of folded plays too. */
  private listed: readonly ProjectSummary[] = [];
  private listedText = '';
  private search = '';

  constructor(options: ProjectsTabOptions) {
    this.options = options;
    this.count = el('span', {
      class: 'list-count',
      attrs: { id: 'project-count', role: 'status' },
    });
    const importButton = el(
      'button',
      {
        class: 'btn btn--sm',
        attrs: {
          type: 'button',
          'data-action': 'import-project',
          'data-tip': 'Import a project from a .ordproject file',
        },
      },
      [icon('upload'), 'Import project…'],
    );
    importButton.addEventListener('click', () => options.onImport());
    this.exportButton = barButton('export-selected', 'upload', 'Export…', '', () =>
      options.onExport(this.selected()),
    );
    this.bar = el(
      'span',
      {
        class: 'picked-bar',
        attrs: { role: 'toolbar', 'aria-label': 'Selected projects', hidden: '' },
      },
      [
        this.exportButton,
        barButton('delete-selected', 'trash-2', 'Delete…', 'To the system’s trash', () =>
          this.deleteSelected(),
        ),
        barButton('clear-selection', null, 'Clear', 'Select nothing (Esc)', () =>
          this.clearSelection(),
        ),
      ],
    );
    this.all.querySelector('input')!.addEventListener('click', () => {
      this.selection.tickAll(this.keys());
      this.drawSelection();
    });
    this.all.addEventListener('keydown', (event) => this.selectionKey(event));
    this.list = el('div', {
      class: 'project-list',
      attrs: {
        id: 'project-list',
        role: 'grid',
        'aria-label': 'Projects',
        'aria-multiselectable': 'true',
        tabindex: '-1',
      },
    });
    this.list.addEventListener('click', (event) => {
      if (event.target === this.list) this.clearSelection();
    });
    this.list.addEventListener('keydown', (event) => this.listKey(event));
    this.pictures = new ProjectPictures(this.list);
    this.element = el('div', { class: 'projects-col' }, [
      el('div', { class: 'list-head' }, [
        this.all,
        this.count,
        this.bar,
        el('span', { class: 'toolbar__spacer' }),
        importButton,
      ]),
      this.list,
    ]);
  }

  selected(): ProjectSummary[] {
    return this.listed.filter((project) => this.selection.has(project.id));
  }

  deleteSelected(): void {
    const projects = this.selected();
    if (projects.length > 0) this.options.onDelete(projects);
  }

  /** Shows `projects` (null while they are being read), those that the search box keeps. */
  show(projects: readonly ProjectSummary[] | ProjectsAway | null, search: string): void {
    this.projects = projects;
    this.search = search;
    this.render();
  }

  /** The library was listed again: the projects' beatmaps may be there now. */
  refresh(): void {
    this.render();
  }

  /** The list is hidden: the next {@link show} draws its pictures again. */
  hide(): void {
    this.pictures.clear();
  }

  /** Stops reading the pictures and gives them back (before the library moves, or for good). */
  stopLoading(): void {
    this.pictures.stop();
  }

  private keys(): string[] {
    return this.listed.map((project) => project.id);
  }

  private render(): void {
    const hadFocus = this.element.contains(document.activeElement);
    const before = this.keys();
    const { cursor } = this.selection;
    keepingFocus(this.list, () => this.draw());
    // Only what is listed stays selected: an action never reaches a project the user cannot find.
    this.selection.keepShown(this.keys());
    // The bar goes with the selection, and the focus with it.
    const lostFocus =
      hadFocus && (!this.element.contains(document.activeElement) || this.barLosesFocus());
    if (this.selection.cursor === null && (cursor !== null || lostFocus)) {
      const near = nearestKept(before, new Set(this.keys()), cursor);
      if (near !== undefined) this.selection.moveCursor(near);
    }
    this.drawSelection();
    if (hadFocus && !this.element.contains(document.activeElement)) this.focusCursor();
    this.scrollToRevealed();
  }

  private draw(): void {
    const all = this.projects;
    this.pictures.clear();
    const away = all !== null && 'away' in all;
    this.all.hidden = away;
    this.list.dataset.state = all === null ? 'loading' : away ? 'away' : 'ready';
    if (all === null || away) {
      this.listed = [];
      this.listedText = '';
      delete this.list.dataset.count;
      this.list.replaceChildren(...(all === null ? [] : [awayNote(all.away)]));
      return;
    }
    const { groups, unreadable } = groupProjects(all, this.search);
    this.listed = [...groups.flatMap((group) => group.shown), ...unreadable];
    const rows = this.listed.length;
    const plays = `${groups.length} ${groups.length === 1 ? 'replay' : 'replays'}`;
    this.listedText =
      rows === all.length
        ? `${versionsText(all.length)} · ${plays}`
        : `${rows} of ${versionsText(all.length)}`;
    this.list.dataset.count = String(rows);
    if (rows === 0) {
      this.list.replaceChildren(this.empty(all.length > 0));
      return;
    }
    keepingOpenMenu(this.list, () =>
      this.list.replaceChildren(
        ...groups.map((group) => this.group(group)),
        ...(unreadable.length === 0 ? [] : [this.unreadable(unreadable)]),
      ),
    );
  }

  private scrollToRevealed(): void {
    if (this.projects === null) return;
    const key = takeRevealed();
    if (key === null) return;
    const target = [...this.list.querySelectorAll<HTMLElement>('[data-play]')].find(
      (node) => node.dataset.play === key,
    );
    target?.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Brings the boxes, the rows and the bar up to date. The rows are not drawn again: a
   * double-click needs the row the first click landed on to still be there.
   */
  private drawSelection(): void {
    const { selection } = this;
    for (const row of this.rows()) {
      const id = row.dataset.project!;
      const on = selection.has(id);
      row.setAttribute('aria-selected', String(on));
      row.querySelector<HTMLInputElement>('input[data-project-check]')!.checked = on;
    }
    for (const box of this.list.querySelectorAll<HTMLInputElement>('input[data-group-check]')) {
      const head = box.closest<HTMLElement>('[data-group]')!;
      const state = selection.boxOf(this.keysOfGroup(head.dataset.group!));
      Object.assign(box, state);
      head.setAttribute('aria-selected', String(state.checked || state.indeterminate));
    }
    this.placeTabStop();
    const all = this.all.querySelector('input')!;
    all.disabled = this.listed.length === 0;
    Object.assign(all, selection.boxOf(this.keys()));
    const count = selection.size;
    this.count.textContent =
      count === 0 ? this.listedText : `${count} of ${this.listed.length} selected`;
    if (this.barLosesFocus()) this.focusCursor();
    this.bar.hidden = count === 0;
    const exportable = this.selected().filter(readable).length;
    this.exportButton.disabled = exportable === 0;
    this.exportButton.dataset.tip =
      exportable < count
        ? `Applies to ${exportable} of the ${count} selected`
        : 'Each project as a .ordproject file, into one folder';
  }

  private barLosesFocus(): boolean {
    return this.selection.size === 0 && this.bar.contains(document.activeElement);
  }

  private clearSelection(): void {
    this.selection.clear();
    this.drawSelection();
    this.options.onSelect(null);
  }

  private rows(): HTMLElement[] {
    return [...this.list.querySelectorAll<HTMLElement>('[data-project]')];
  }

  private keysOfGroup(key: string): string[] {
    return this.listed
      .filter((project) => readable(project) && playKeyOf(project.meta!.plays[0]!) === key)
      .map((project) => project.id);
  }

  /** The row of the project `id`, or the header of its play while that is folded. */
  private stopOf(id: string | undefined): HTMLElement | null {
    const row = this.rows().find((entry) => entry.dataset.project === id) ?? null;
    const folded = row?.closest('[data-folded="true"]');
    return folded?.querySelector<HTMLElement>('[data-group]') ?? row;
  }

  private placeTabStop(): void {
    const stop = this.stopOf(this.selection.cursor ?? this.listed[0]?.id);
    for (const row of this.list.querySelectorAll('[data-group], [data-project]'))
      row.setAttribute('tabindex', row === stop ? '0' : '-1');
  }

  private focusCursor(): void {
    const stop = this.stopOf(this.selection.cursor ?? undefined);
    (stop ?? this.list).focus({ preventScroll: true });
  }

  private showRow(row: HTMLElement): void {
    const section = row.closest<HTMLElement>('[data-folded="true"]');
    if (section === null) return;
    unfold(section.dataset.play!);
    this.markFolded(section, false);
  }

  private markFolded(section: HTMLElement, folded: boolean): void {
    section.dataset.folded = String(folded);
    const toggle = section.querySelector('[data-action="toggle-group"]')!;
    toggle.setAttribute('aria-expanded', String(!folded));
    toggle.setAttribute('aria-label', folded ? 'Show the versions' : 'Hide the versions');
    this.placeTabStop();
  }

  private isAboveRows(target: EventTarget | null): boolean {
    return target === this.list || (target as HTMLElement).dataset.group !== undefined;
  }

  private selectionKey(event: KeyboardEvent): void {
    if (event.altKey) return;
    if (event.ctrlKey && event.key.toLowerCase() === 'a') {
      this.selection.setAll(this.keys());
      this.drawSelection();
    } else if (event.key === 'Escape' && this.selection.size > 0) this.clearSelection();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  private listKey(event: KeyboardEvent): void {
    this.selectionKey(event);
    if (event.altKey || event.defaultPrevented) return;
    if (event.key === 'Backspace' && this.selection.size > 0) this.deleteSelected();
    else if (this.isAboveRows(event.target) && /^Arrow(Up|Down)$/.test(event.key)) {
      const id = this.selection.cursor ?? this.listed[0]?.id;
      const row = this.rows().find((entry) => entry.dataset.project === id);
      if (row !== undefined) {
        this.selection.moveCursor(id!);
        this.showRow(row);
      }
      this.focusCursor();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  private wire(row: HTMLElement, project: ProjectSummary, open: () => void): void {
    const { selection } = this;
    const { id } = project;
    const box = row.querySelector<HTMLElement>('.project-pick')!;
    const inControl = (event: Event): boolean =>
      (event.target as Element).closest('button, .project-pick') !== null;
    box.querySelector('input')!.addEventListener('click', (event) => {
      selection.tick(id, this.keys(), event.shiftKey);
      this.drawSelection();
      row.focus({ preventScroll: true });
    });
    row.addEventListener('focus', () => {
      selection.moveCursor(id);
      this.placeTabStop();
    });
    row.addEventListener('click', (event) => {
      if (inControl(event)) return;
      const plain = !event.shiftKey && !event.ctrlKey;
      selection.press(id, this.keys(), event);
      this.drawSelection();
      if (plain) this.options.onSelect(id);
    });
    row.addEventListener('dblclick', (event) => {
      if (!inControl(event) && !event.ctrlKey && !event.shiftKey) open();
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (!selection.has(id)) this.options.onSelect(id);
      selection.pressForMenu(id);
      this.drawSelection();
      const projects = this.selected();
      openContextMenu(
        projects.length === 1 ? this.options.menu(project) : this.menuOf(projects),
        event.clientX,
        event.clientY,
        row,
      );
    });
    row.addEventListener('keydown', (event) =>
      rowKey(event, row, {
        rows: () => this.rows(),
        choose: () => {
          if (event.key === 'Enter') {
            if (!event.repeat) open();
            return;
          }
          selection.toggle(id);
          this.drawSelection();
        },
        arrive: (next) => {
          const to = next.dataset.project!;
          this.showRow(next);
          selection.step(id, to, this.keys(), event);
          this.drawSelection();
          if (!event.shiftKey && !event.ctrlKey) this.options.onSelect(to);
        },
      }),
    );
  }

  private menuOf(projects: readonly ProjectSummary[]): DropdownItem[] {
    const exportable = projects.filter(readable).length;
    return [
      {
        label: `Export ${plural(exportable, 'project')}…`,
        icon: 'upload',
        name: 'export-selected',
        disabled: exportable === 0,
        run: () => this.options.onExport(projects),
      },
      {
        label: `Delete ${plural(projects.length, 'project')}…`,
        icon: 'trash-2',
        name: 'delete-selected',
        danger: true,
        separated: true,
        note: shortcutLabel('library.delete'),
        run: () => this.options.onDelete(projects),
      },
      {
        label: 'Clear selection',
        icon: 'x',
        name: 'clear-selection',
        note: 'Esc',
        run: () => this.clearSelection(),
      },
    ];
  }

  private empty(filtered: boolean): HTMLElement {
    return el('div', { class: 'list-empty project-empty' }, [
      el('div', { class: 'empty__icon' }, [icon('folder-open')]),
      el('b', { text: filtered ? 'No projects match the search' : 'No projects yet' }),
      el('span', {
        text: filtered
          ? 'Change the words in the search box.'
          : 'A project is made the first time you change a replay, or a beatmap played with Auto, in the studio. Import one from a .ordproject file, or drop it on this window.',
      }),
    ]);
  }

  /** The beatmap's background as a small picture (empty when the beatmap has none, or is not there). */
  private art(project: ProjectSummary, className: string): HTMLElement {
    const art = el('div', { class: className });
    const play = playOfProject(project, this.options.index());
    if (typeof play !== 'string' && play.difficulty.info.background !== null) {
      const { setId, info } = play.difficulty;
      art.append(this.pictures.canvas(beatmapSetFileUrl(setId, info.background!)));
    }
    return art;
  }

  private group(group: PlayGroup): HTMLElement {
    const { opens } = group;
    const meta = opens.meta!;
    const play = playOfProject(opens, this.options.index());
    const state = typeof play === 'string' ? play : 'ready';
    const folded = isFolded(group.key);
    const toggle = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm project-group__toggle',
        attrs: {
          type: 'button',
          'data-action': 'toggle-group',
          'aria-expanded': String(!folded),
          'aria-label': folded ? 'Show the versions' : 'Hide the versions',
        },
      },
      [icon('chevron-down')],
    );
    const open = el(
      'button',
      {
        class: 'btn btn--primary btn--sm',
        attrs: {
          type: 'button',
          'data-action': 'open-latest',
          'data-tip':
            shapeOfVersion(opens) === 'horizontal'
              ? 'Opens the 16:9 version edited last'
              : 'Opens the 9:16 version edited last (there is no 16:9 version)',
        },
      },
      [icon('play', 'solid'), `Open · ${meta.name}`],
    );
    open.disabled = state !== 'ready';
    open.addEventListener('click', () => this.options.onOpen(opens));
    const versions = el('button', {
      class: 'btn btn--primary btn--sm project-group__more',
      attrs: { type: 'button', 'data-action': 'open-version-menu', 'aria-label': 'Open a version' },
    });
    versions.append(icon('chevron-down'));
    versions.disabled = state !== 'ready';
    const box = pickBox('data-group-check', `Select the versions of ${meta.title}`, true);
    const now = Date.now();
    attachDropdown(
      versions,
      group.versions.map((version, index) => ({
        label: version.meta!.name,
        icon: 'play' as const,
        name: 'open-version',
        note: index === 0 ? 'last edited' : ago(version.modifiedAt, now),
        run: () => this.options.onOpen(version),
      })),
      `versions:${group.key}`,
    );
    const head = el(
      'div',
      {
        class: 'project-group__head',
        attrs: {
          role: 'row',
          tabindex: '-1',
          'data-group': group.key,
          'data-focus-key': group.key,
        },
      },
      [
        el('span', { attrs: { role: 'gridcell' } }, [toggle]),
        box,
        this.art(opens, 'project-art project-art--group'),
        el('span', { class: 'project-group__title', attrs: { role: 'gridcell' } }, [
          el('b', { text: meta.title }),
          el('span', {
            class: 'faint',
            text: `${meta.subtitle} · ${versionsText(group.versions.length)}`,
          }),
        ]),
        state === 'missing'
          ? el('span', { class: 'badge badge--warning' }, [
              icon('triangle-alert'),
              'Beatmap missing',
            ])
          : null,
        el('span', { class: 'project-group__split', attrs: { role: 'gridcell' } }, [
          open,
          versions,
        ]),
      ],
    );
    const inControl = (event: Event): boolean =>
      (event.target as Element).closest('button, .project-pick') !== null;
    const keys = group.shown.map((version) => version.id);
    const tickGroup = (): void => {
      this.selection.tickAll(keys);
      this.drawSelection();
    };
    box.querySelector('input')!.addEventListener('click', tickGroup);
    head.addEventListener('keydown', (event) => {
      if (event.target !== head || event.key !== ' ' || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      tickGroup();
    });
    head.addEventListener('click', (event) => {
      if (inControl(event)) return;
      if (event.ctrlKey && !event.shiftKey) tickGroup();
      else {
        const plain = keys.includes(opens.id) ? opens.id : keys[0]!;
        const id = event.shiftKey ? keys.at(-1)! : plain;
        this.selection.press(id, this.keys(), event);
        this.drawSelection();
        if (!event.shiftKey) this.options.onSelect(id);
      }
      this.focusCursor();
    });
    const fold = (): void => this.markFolded(section, toggleFolded(group.key));
    toggle.addEventListener('click', fold);
    head.addEventListener('dblclick', (event) => {
      if (!inControl(event)) fold();
    });
    const section = el(
      'div',
      {
        class: 'project-group',
        attrs: {
          'data-play': group.key,
          'data-state': state,
          'data-folded': String(folded),
          role: 'rowgroup',
        },
      },
      [
        head,
        el(
          'div',
          { class: 'project-group__rows', attrs: { role: 'presentation' } },
          group.shown.map((version) => this.row(version, versionTag(group, version))),
        ),
      ],
    );
    return section;
  }

  private row(project: ProjectSummary, tag: ReturnType<typeof versionTag>): HTMLElement {
    const play = playOfProject(project, this.options.index());
    const open = (): void => this.options.onOpen(project);
    const row = versionRow(project, {
      state: typeof play === 'string' ? play : 'ready',
      tag,
      art: this.art(project, 'project-art'),
      menu: this.options.menu(project),
      onOpen: open,
    });
    this.wire(row, project, open);
    return row;
  }

  /** The files that cannot be read, below the plays. */
  private unreadable(projects: readonly ProjectSummary[]): HTMLElement {
    return el(
      'div',
      {
        class: 'project-group project-group--unreadable',
        attrs: { 'data-play': 'unreadable', role: 'rowgroup' },
      },
      [
        el('div', { class: 'project-group__head', attrs: { role: 'row' } }, [
          el('span', { class: 'project-group__title', attrs: { role: 'gridcell' } }, [
            el('b', { text: 'Unreadable' }),
            el('span', {
              class: 'faint',
              text: 'These files cannot be read. They may be damaged or made by a newer version; keep them if you are not sure.',
            }),
          ]),
        ]),
        el(
          'div',
          { class: 'project-group__rows', attrs: { role: 'presentation' } },
          projects.map((project) => {
            const row = unreadableRow(project, this.options.menu(project));
            this.wire(row, project, () => this.options.onOpen(project));
            return row;
          }),
        ),
      ],
    );
  }
}
