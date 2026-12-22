/**
 * The projects tab: the library's projects grouped by the play they were made for, the play saved
 * last first. A play's header has its title, whose play it is, how many versions it has and a
 * split button that opens the version saved last (the arrow lists the others); under it, folded
 * or not, each version is a row with its name, when it was saved, its length and its media, and
 * opens in the studio. A row's menu works on the version (rename, a copy, export, delete into
 * the system's trash). Files that cannot be read are listed last, to be deleted.
 */

import type { ProjectSummary } from '@ord/core';
import { el } from '../../dom.ts';
import { beatmapSetFileUrl } from '../../library/files.ts';
import type { LibraryIndex } from '../../library/library-index.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import { ago } from '../../time-ago.ts';
import { attachDropdown, keepingOpenMenu, openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import { formatLength } from '../screen/library-model.ts';
import { isFolded, takeRevealed, toggleFolded } from './project-groups.ts';
import { ProjectPictures } from './project-pictures.ts';
import { groupProjects, playOfProject } from './projects-model.ts';
import type { PlayGroup } from './projects-model.ts';

export interface ProjectsTabOptions {
  /** The library as listed now (the beatmaps and replays the projects were made for). */
  index(): Pick<LibraryIndex, 'sets' | 'replays'>;
  /** Opens the project in the studio (its beatmap is in the library). */
  onOpen(project: ProjectSummary): void;
  /** The items of a project's menu (also its right-click menu). */
  menu(project: ProjectSummary): DropdownItem[];
  /** A version row or a play's header was clicked: the project it stands for. */
  onSelect(id: string): void;
  /** The "Import project…" button. */
  onImport(): void;
}

/** "3 versions", "1 version". */
function versionsText(count: number): string {
  return `${count} version${count === 1 ? '' : 's'}`;
}

export class ProjectsTab {
  readonly element: HTMLElement;
  private readonly options: ProjectsTabOptions;
  private readonly count: HTMLElement;
  private readonly list: HTMLElement;
  private readonly pictures: ProjectPictures;
  private projects: readonly ProjectSummary[] | null = null;
  private search = '';
  /** The version selected (its beatmap's song is what the preview plays); null for none. */
  selectedId: string | null = null;

  constructor(options: ProjectsTabOptions) {
    this.options = options;
    this.count = el('span', { class: 'list-count', attrs: { id: 'project-count' } });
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
    this.list = el('div', {
      class: 'project-list',
      attrs: { id: 'project-list', role: 'list', 'aria-label': 'Projects' },
    });
    this.pictures = new ProjectPictures(this.list);
    this.element = el('div', { class: 'projects-col' }, [
      el('div', { class: 'list-head' }, [
        this.count,
        el('span', { class: 'toolbar__spacer' }),
        importButton,
      ]),
      this.list,
    ]);
  }

  /** Shows `projects` (null while they are being read), those that the search box keeps. */
  show(projects: readonly ProjectSummary[] | null, search: string): void {
    this.projects = projects;
    this.search = search;
    this.render();
  }

  /** Marks `id` as the selected version. */
  setSelection(id: string | null): void {
    this.selectedId = id;
    for (const row of this.list.querySelectorAll<HTMLElement>('[data-project]')) {
      row.setAttribute('aria-selected', String(row.dataset.project === id));
    }
    for (const head of this.list.querySelectorAll<HTMLElement>('[data-head-of]')) {
      head.setAttribute('aria-selected', String(head.dataset.headOf === id));
    }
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

  private render(): void {
    const all = this.projects;
    this.pictures.clear();
    this.list.dataset.state = all === null ? 'loading' : 'ready';
    if (all === null) {
      this.count.textContent = '';
      this.list.replaceChildren();
      return;
    }
    const { groups, unreadable } = groupProjects(all, this.search);
    const rows = groups.reduce((sum, group) => sum + group.shown.length, unreadable.length);
    const plays = `${groups.length} ${groups.length === 1 ? 'replay' : 'replays'}`;
    this.count.textContent =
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
    this.setSelection(this.selectedId);
    const key = takeRevealed();
    if (key !== null) {
      const target = [...this.list.querySelectorAll<HTMLElement>('[data-play]')].find(
        (node) => node.dataset.play === key,
      );
      target?.scrollIntoView({ block: 'nearest' });
    }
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
    const latest = group.versions[0]!;
    const meta = latest.meta!;
    const play = playOfProject(latest, this.options.index());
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
          'data-tip': 'Opens the version edited last',
        },
      },
      [icon('play', 'solid'), `Open · ${meta.name}`],
    );
    open.disabled = state !== 'ready';
    open.addEventListener('click', () => this.options.onOpen(latest));
    const versions = el('button', {
      class: 'btn btn--primary btn--sm project-group__more',
      attrs: { type: 'button', 'data-action': 'open-version-menu', 'aria-label': 'Open a version' },
    });
    versions.append(icon('chevron-down'));
    versions.disabled = state !== 'ready';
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
        attrs: { 'data-group': group.key, 'data-head-of': latest.id },
      },
      [
        toggle,
        this.art(latest, 'project-art project-art--group'),
        el('span', { class: 'project-group__title' }, [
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
        el('span', { class: 'project-group__split' }, [open, versions]),
      ],
    );
    head.addEventListener('click', (event) => {
      if ((event.target as Element).closest('button') === null) this.options.onSelect(latest.id);
    });
    const fold = (): void => {
      const now = toggleFolded(group.key);
      section.dataset.folded = String(now);
      toggle.setAttribute('aria-expanded', String(!now));
      toggle.setAttribute('aria-label', now ? 'Show the versions' : 'Hide the versions');
    };
    toggle.addEventListener('click', fold);
    head.addEventListener('dblclick', (event) => {
      if ((event.target as Element).closest('button') === null) fold();
    });
    const section = el(
      'div',
      {
        class: 'project-group',
        attrs: {
          'data-play': group.key,
          'data-state': state,
          'data-folded': String(folded),
          role: 'group',
        },
      },
      [
        head,
        el(
          'div',
          { class: 'project-group__rows' },
          group.shown.map((version) =>
            this.row(version, version === latest && group.versions.length > 1),
          ),
        ),
      ],
    );
    return section;
  }

  private row(project: ProjectSummary, last: boolean): HTMLElement {
    const play = playOfProject(project, this.options.index());
    const meta = project.meta!;
    const open = el(
      'button',
      { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'open-project' } },
      [icon('play', 'solid'), 'Open'],
    );
    const menuButton = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: { type: 'button', 'aria-label': 'Version actions', 'data-action': 'project-menu' },
    });
    menuButton.append(icon('ellipsis'));
    attachDropdown(menuButton, this.options.menu(project), `project:${project.id}`);
    open.addEventListener('click', () => this.options.onOpen(project));
    open.disabled = typeof play === 'string';
    const media = `${meta.mediaCount} media item${meta.mediaCount === 1 ? '' : 's'}`;
    const row = el(
      'div',
      {
        class: 'project-row',
        attrs: {
          role: 'listitem',
          'data-project': project.id,
          'data-state': typeof play === 'string' ? play : 'ready',
        },
      },
      [
        this.art(project, 'project-art'),
        el('span', { class: 'project-row__title' }, [
          el('span', { class: 'project-row__name' }, [
            el('b', { text: meta.name }),
            last
              ? el('span', {
                  class: 'tag',
                  text: 'Last edited · opens by default',
                  attrs: { 'data-tag': 'last-edited' },
                })
              : null,
          ]),
          el('span', { class: 'faint', text: media }),
        ]),
        el('span', {
          class: 'project-row__date',
          text: ago(project.modifiedAt, Date.now()),
          attrs: { 'data-tip': formatReplayDate(project.modifiedAt) },
        }),
        el('span', { class: 'project-row__length', text: formatLength(meta.durationMs) }),
        open,
        menuButton,
      ],
    );
    row.addEventListener('click', (event) => {
      if ((event.target as Element).closest('button') === null) this.options.onSelect(project.id);
    });
    row.addEventListener('dblclick', () => {
      if (typeof play !== 'string') this.options.onOpen(project);
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openContextMenu(this.options.menu(project), event.clientX, event.clientY, menuButton);
    });
    return row;
  }

  /** The files that cannot be read, below the plays. */
  private unreadable(projects: readonly ProjectSummary[]): HTMLElement {
    return el(
      'div',
      { class: 'project-group', attrs: { 'data-play': 'unreadable', role: 'group' } },
      [
        el('div', { class: 'project-group__head' }, [
          el('span', { class: 'project-group__title' }, [
            el('b', { text: 'Unreadable' }),
            el('span', {
              class: 'faint',
              text: 'These files cannot be read. They may be damaged or made by a newer version; keep them if you are not sure.',
            }),
          ]),
        ]),
        el(
          'div',
          { class: 'project-group__rows' },
          projects.map((project) => {
            const menuButton = el('button', {
              class: 'icon-btn icon-btn--sm',
              attrs: {
                type: 'button',
                'aria-label': 'Version actions',
                'data-action': 'project-menu',
              },
            });
            menuButton.append(icon('ellipsis'));
            attachDropdown(menuButton, this.options.menu(project), `project:${project.id}`);
            return el(
              'div',
              {
                class: 'project-row project-row--unreadable',
                attrs: { role: 'listitem', 'data-project': project.id, 'data-state': 'damaged' },
              },
              [
                el('span'),
                el('span', { class: 'project-row__title' }, [
                  el('b', { text: '(unreadable project)' }),
                  el('span', { class: 'badge badge--danger' }, [
                    icon('triangle-alert'),
                    'Unreadable',
                  ]),
                ]),
                el('span', {
                  class: 'project-row__date',
                  text: ago(project.modifiedAt, Date.now()),
                }),
                el('span'),
                el('span'),
                menuButton,
              ],
            );
          }),
        ),
      ],
    );
  }
}
