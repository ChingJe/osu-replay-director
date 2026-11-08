/**
 * The projects tab: every project of the library, the most recently saved first. A row shows the
 * project's name and whose play it is, whether its beatmap is in the library, when it was saved
 * and how large the file is, and opens the project in the studio; its menu deletes it (into
 * the system's trash).
 */

import type { ProjectSummary } from '@ord/core';
import { el } from '../dom.ts';
import { formatReplayDate } from '../library/replay-model.ts';
import type { LibraryIndex } from '../library/library-index.ts';
import { formatBytes } from '../messages.ts';
import { attachDropdown } from '../ui/dropdown.ts';
import type { DropdownItem } from '../ui/dropdown.ts';
import { icon } from '../ui/icons.ts';
import { matchingProjects, playOfProject } from './projects-model.ts';

export interface ProjectsTabOptions {
  /** The library as listed now (the beatmaps and replays the projects were made for). */
  index(): Pick<LibraryIndex, 'sets' | 'replays'>;
  /** Opens the project in the studio (its beatmap is in the library). */
  onOpen(project: ProjectSummary): void;
  /** The items of a project's "…" menu. */
  menu(project: ProjectSummary): DropdownItem[];
  /** The "Import project…" button. */
  onImport(): void;
}

export class ProjectsTab {
  readonly element: HTMLElement;
  private readonly options: ProjectsTabOptions;
  private readonly count: HTMLElement;
  private readonly list: HTMLElement;
  private projects: readonly ProjectSummary[] | null = null;
  private search = '';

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

  /** The library was listed again: the projects' beatmaps may be there now. */
  refresh(): void {
    this.render();
  }

  private render(): void {
    const all = this.projects;
    this.list.dataset.state = all === null ? 'loading' : 'ready';
    if (all === null) {
      this.count.textContent = '';
      this.list.replaceChildren();
      return;
    }
    const shown = matchingProjects(all, this.search);
    this.count.textContent =
      shown.length === all.length
        ? `${all.length} project${all.length === 1 ? '' : 's'}`
        : `${shown.length} of ${all.length} projects`;
    this.list.dataset.count = String(shown.length);
    if (shown.length === 0) {
      this.list.replaceChildren(this.empty(all.length > 0));
      return;
    }
    this.list.replaceChildren(...shown.map((project) => this.row(project)));
  }

  private empty(filtered: boolean): HTMLElement {
    return el('div', { class: 'list-empty project-empty' }, [
      el('div', { class: 'empty__icon' }, [icon('folder-open')]),
      el('b', { text: filtered ? 'No projects match the search' : 'No projects yet' }),
      el('span', {
        text: filtered
          ? 'Change the words in the search box.'
          : 'A project is made when you open a replay, or a beatmap with Auto, in the studio. Import one from a .ordproject file, or drop it on this window.',
      }),
    ]);
  }

  private row(project: ProjectSummary): HTMLElement {
    const play = playOfProject(project, this.options.index());
    const open = el(
      'button',
      {
        class: 'btn btn--sm',
        attrs: { type: 'button', 'data-action': 'open-project' },
      },
      [icon('play', 'solid'), 'Open'],
    );
    const menu = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: { type: 'button', 'aria-label': 'Project actions', 'data-action': 'project-menu' },
    });
    menu.append(icon('ellipsis'));
    attachDropdown(menu, this.options.menu(project), `project:${project.id}`);
    open.addEventListener('click', () => this.options.onOpen(project));
    open.disabled = typeof play === 'string';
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
        el('span', { class: 'project-row__title' }, [
          el('b', { text: project.meta?.name ?? '(unreadable project)' }),
          el('span', { class: 'faint', text: project.meta?.subtitle ?? '' }),
        ]),
        el('span', { class: 'project-row__status' }, [this.status(play)]),
        el('span', { class: 'project-row__date', text: formatReplayDate(project.modifiedAt) }),
        el('span', { class: 'project-row__size faint', text: formatBytes(project.bytes) }),
        open,
        menu,
      ],
    );
    row.addEventListener('dblclick', () => {
      if (typeof play !== 'string') this.options.onOpen(project);
    });
    return row;
  }

  private status(play: ReturnType<typeof playOfProject>): Node | string {
    if (play === 'damaged') {
      return el('span', { class: 'badge badge--danger' }, [icon('triangle-alert'), 'Unreadable']);
    }
    if (play === 'missing') {
      return el('span', { class: 'badge badge--warning' }, [
        icon('triangle-alert'),
        'Beatmap missing',
      ]);
    }
    return '';
  }
}
