/**
 * The projects of the library screen: the list the main process keeps (read when the tab is
 * shown and whenever it announces `projects.changed`), the tab that shows it, and what its
 * rows do: open a project in the studio, delete it into the trash.
 */

import { nextProjectName, versionNameProblem, versionsOf } from '@ord/core';
import type { ProjectSummary } from '@ord/core';
import { call, onEvent } from '../ipc.ts';
import type { IndexedDifficulty, IndexedReplay, LibraryIndex } from '../library/library-index.ts';
import type { DropdownItem } from '../ui/dropdown.ts';
import { showToast } from '../ui/toast.ts';
import { askVersionName } from '../ui/version-dialog.ts';
import { confirmDelete } from './library-dialogs.ts';
import { exportProject } from './export-project-dialog.ts';
import { openImportProjectDialog, pickAndImportProject } from './project-dialogs.ts';
import { shortcutLabel } from '../keys/shortcuts.ts';
import { playOfProject } from './projects-model.ts';
import { ProjectsTab } from './projects-tab.ts';

export interface LibraryProjectsOptions {
  index(): Pick<LibraryIndex, 'sets' | 'replays'>;
  /**
   * Plays a difficulty with Auto (`replay` null) or with a replay: opens the studio, on the
   * project `projectId`.
   */
  play(difficulty: IndexedDifficulty, replay: IndexedReplay | null, projectId: string): void;
  onError(error: unknown): void;
}

export class LibraryProjects {
  readonly tab: ProjectsTab;
  private readonly options: LibraryProjectsOptions;
  private projects: readonly ProjectSummary[] | null = null;
  private search = '';
  private shown = false;
  private disposed = false;
  private readonly stopListening: () => void;

  constructor(options: LibraryProjectsOptions) {
    this.options = options;
    this.tab = new ProjectsTab({
      index: () => options.index(),
      onOpen: (project) => this.open(project),
      menu: (project) => this.menu(project),
      onImport: () => pickAndImportProject(() => this.afterImport()),
    });
    this.stopListening = onEvent(window.ord, 'projects.changed', () => {
      if (this.shown) this.load();
    });
  }

  /** The tab is shown (or hidden); the list is read anew each time it is shown. */
  setShown(shown: boolean, search: string): void {
    const appeared = shown && !this.shown;
    this.shown = shown;
    this.search = search;
    if (appeared) this.load();
    else if (shown) this.tab.show(this.projects, search);
  }

  /** The library was listed again: the beatmaps of the projects may have come or gone. */
  libraryChanged(): void {
    if (this.shown) this.tab.refresh();
  }

  dispose(): void {
    this.disposed = true;
    this.stopListening();
  }

  /** Offers to import the `.ordproject` file a drop gave a token for. */
  importDropped(token: string): void {
    openImportProjectDialog(token, () => this.afterImport());
  }

  /** A project was imported: the list shows it. */
  private afterImport(): void {
    if (this.shown) this.load();
  }

  private load(): void {
    call('projects.list', {}).then(
      (projects) => {
        if (this.disposed) return;
        this.projects = projects;
        this.tab.show(projects, this.search);
      },
      (error: unknown) => this.options.onError(error),
    );
  }

  private open(project: ProjectSummary): void {
    const play = playOfProject(project, this.options.index());
    if (play === 'damaged') {
      showToast('This project file cannot be read. Delete it to start the play afresh.', 'error');
    } else if (play === 'missing') {
      showToast(
        'The beatmap (or replay) of this project is not in the library. Import it, then open the project again.',
        'warning',
      );
    } else {
      this.options.play(play.difficulty, play.replay, play.id);
    }
  }

  private menu(project: ProjectSummary): DropdownItem[] {
    if (project.damaged || project.meta === null) {
      return [
        {
          label: 'Delete project',
          icon: 'trash-2',
          name: 'delete-project',
          danger: true,
          run: () => this.delete(project),
        },
      ];
    }
    return [
      {
        label: 'Open',
        icon: 'play',
        name: 'open-version',
        disabled: typeof playOfProject(project, this.options.index()) === 'string',
        run: () => this.open(project),
      },
      {
        label: 'Rename…',
        icon: 'pencil',
        name: 'rename-project',
        note: shortcutLabel('studio.renameProject'),
        run: () => this.rename(project),
      },
      {
        label: 'Save a copy as…',
        icon: 'copy',
        name: 'copy-project',
        run: () => this.copy(project),
      },
      {
        label: 'Export…',
        icon: 'upload',
        name: 'export-project',
        disabled: project.damaged,
        run: () => void exportProject(project),
      },
      {
        label: 'Delete project',
        icon: 'trash-2',
        name: 'delete-project',
        danger: true,
        run: () => this.delete(project),
      },
    ];
  }

  /** The names of the play's versions other than `project` (what its new name may not be). */
  private otherNames(project: ProjectSummary): string[] {
    const play = project.meta?.plays[0];
    if (play === undefined || this.projects === null) return [];
    return versionsOf(this.projects, play).flatMap((entry) =>
      entry.id === project.id || entry.meta === null ? [] : [entry.meta.name],
    );
  }

  private rename(project: ProjectSummary): void {
    const meta = project.meta!;
    const taken = this.otherNames(project);
    void askVersionName({
      title: 'Rename…',
      name: 'rename',
      intro: [
        'Changes the name of ',
        { bold: meta.name },
        '. Its timeline and layout stay as they are.',
      ],
      value: meta.name,
      action: 'Rename',
      problem: (name) => versionNameProblem(name, taken),
      submit: async (name) => {
        if (name !== meta.name) await call('projects.rename', { id: project.id, name });
      },
    }).catch((error: unknown) => this.options.onError(error));
  }

  private copy(project: ProjectSummary): void {
    const meta = project.meta!;
    const taken = [...this.otherNames(project), meta.name];
    void askVersionName({
      title: 'Save a copy as…',
      name: 'copy',
      intro: [
        'Copies the timeline, layout and media of ',
        { bold: meta.name },
        ' into a new version of this replay. The original stays as it is.',
      ],
      value: nextProjectName(meta.name, taken),
      action: 'Save',
      problem: (name) => versionNameProblem(name, taken),
      submit: async (name) => {
        await call('projects.duplicate', { id: project.id, name });
      },
    })
      .then((saved) => {
        if (saved !== null) showToast(`Saved a copy as ‘${saved}’`, 'success');
      })
      .catch((error: unknown) => this.options.onError(error));
  }

  private delete(project: ProjectSummary): void {
    confirmDelete({
      title: 'Delete this project?',
      text: [
        project.meta === null
          ? 'This file, which cannot be read, is removed from the library.'
          : `The version ‘${project.meta.name}’ of ${project.meta.title} is removed from the library; the replay and the media files are not touched.`,
      ],
      offerDontAsk: false,
      onConfirm: () => {
        call('projects.delete', { id: project.id }).then(
          () => showToast('Deleted the project.', 'success'),
          (error: unknown) => this.options.onError(error),
        );
      },
    });
  }
}
