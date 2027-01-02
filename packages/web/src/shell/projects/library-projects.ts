import { latestOfShape, namesOf, newProjectId, versionsOf } from '@ord/core';
import type { LibraryProblem, ProjectSummary } from '@ord/core';
import { IpcCallError, call, onEvent } from '../../ipc.ts';
import type {
  IndexedDifficulty,
  IndexedReplay,
  LibraryIndex,
} from '../../library/library-index.ts';
import { baseName, describeError } from '../../messages.ts';
import { projectPlay } from '../../project/project.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { showToast } from '../../ui/toast.ts';
import type { ToastHandle } from '../../ui/toast.ts';
import { askCopyVersion, askRenameVersion } from '../../ui/version-dialog.ts';
import { askDeleteProjects, deleteEach, tellDeleted } from './delete-projects.ts';
import type { DeleteAsking } from './delete-projects.ts';
import { exportProject } from './export-project-dialog.ts';
import { exportProjects } from './export-projects-dialog.ts';
import { openImportProjectDialog, pickAndImportProject } from './project-dialogs.ts';
import { playOfProject, whyMissing, whyUnreadable } from './projects-model.ts';
import { ProjectsTab } from './projects-tab.ts';
import type { ProjectsAway } from './projects-tab.ts';

export interface LibraryProjectsOptions {
  index(): Pick<LibraryIndex, 'sets' | 'replays'>;
  /**
   * Plays a difficulty with Auto (`replay` null) or with a replay, on the project `projectId`:
   * in the player, or in the studio (`openStudio`).
   */
  play(
    difficulty: IndexedDifficulty,
    replay: IndexedReplay | null,
    projectId: string,
    openStudio: boolean,
  ): void;
  /** The selected project changed, or the list it is chosen from did. */
  onSelect(): void;
  /** The projects cannot be read: what is wrong with the library, asked anew. */
  onProblem(problem: LibraryProblem | null): void;
  onError(error: unknown): void;
  readonly deleting: DeleteAsking;
}

export class LibraryProjects {
  readonly tab: ProjectsTab;
  private readonly options: LibraryProjectsOptions;
  private projects: readonly ProjectSummary[] | null = null;
  private away: ProjectsAway | null = null;
  private unread = false;
  private toast: ToastHandle | null = null;
  private search = '';
  private shown = false;
  private disposed = false;
  private deleting = false;
  /** The project selected alone last; adding others to the selection keeps its song. */
  private heard: string | null = null;
  private readonly stopListening: () => void;

  constructor(options: LibraryProjectsOptions) {
    this.options = options;
    this.tab = new ProjectsTab({
      index: () => options.index(),
      onOpen: (project) => this.open(project),
      menu: (project) => this.menu(project),
      onImport: () => pickAndImportProject(() => this.afterImport()),
      onSelect: (id) => {
        this.heard = id;
        options.onSelect();
      },
      heard: () => this.heard,
      onExport: (projects) =>
        void (projects.length === 1 ? exportProject(projects[0]!) : exportProjects(projects)),
      onDelete: (projects) => this.delete(projects),
    });
    this.stopListening = onEvent(window.ord, 'projects.changed', () => {
      if (!this.deleting) this.reload();
    });
    // Also while the tab is not shown: the menus of the replays say what versions there are.
    this.reload();
  }

  /** The id of the vertical version of `replay` saved last; null when it has none, or before the list is read. */
  verticalVersion(replay: IndexedReplay): string | null {
    if (this.projects === null) return null;
    return latestOfShape(this.projects, projectPlay.replay(replay.id), 'vertical')?.id ?? null;
  }

  /** The tab is shown (or hidden); the list is read anew each time it is shown. */
  setShown(shown: boolean, search: string): void {
    const appeared = shown && !this.shown;
    if (!shown && this.shown) this.tab.hide();
    this.shown = shown;
    this.search = search;
    if (appeared) this.reload();
    else if (shown) this.tab.show(this.away ?? this.projects, search);
  }

  /** The project whose song is heard: the last one selected alone; null when it is gone. */
  heardProject(): ProjectSummary | null {
    return this.projects?.find((project) => project.id === this.heard) ?? null;
  }

  dispose(): void {
    this.disposed = true;
    this.stopListening();
    this.tab.stopLoading();
  }

  /** Offers to import the `.ordproject` file a drop gave a token for. */
  importDropped(token: string): void {
    openImportProjectDialog(token, () => this.afterImport());
  }

  /** A project was imported: the list shows it. */
  private afterImport(): void {
    this.reload();
  }

  reload(): void {
    call('projects.list', {}).then(
      (projects) => {
        if (this.disposed) return;
        this.projects = projects;
        this.away = null;
        this.unread = false;
        this.toast?.dismiss();
        this.toast = null;
        if (!this.shown) return;
        this.tab.show(projects, this.search);
        this.options.onSelect();
      },
      (error: unknown) => {
        if (this.disposed) return;
        const away = error instanceof IpcCallError && error.code === 'FOLDER_UNREACHABLE';
        // A list that was read before stays, with what is selected in it.
        this.away = away && this.projects === null ? { away: null } : null;
        this.unread = away;
        if (!this.shown) return;
        if (this.away !== null) this.tab.show(this.away, this.search);
        if (away) void this.tellAway(error);
        else this.options.onError(error);
      },
    );
  }

  /** Told in one place: the notice above the lists, else the tab, else a toast. */
  private async tellAway(error: IpcCallError): Promise<void> {
    const problem = await call('library.problem', {}).catch(() => undefined);
    if (this.disposed) return;
    // A question that failed says nothing against the notice that is there.
    if (problem !== undefined) this.options.onProblem(problem);
    if (!this.unread || !this.shown) return;
    const told = problem?.kind === 'folderAway' ? problem : null;
    const folder = told?.away.find((each) => baseName(each) === 'projects');
    if (folder !== undefined && folder === told?.folder) return;
    if (folder !== undefined && this.away !== null) {
      this.away = { away: folder };
      this.tab.show(this.away, this.search);
      return;
    }
    this.toast?.dismiss();
    this.toast = showToast(
      folder === undefined
        ? describeError(error)
        : `${folder} cannot be reached, so your projects were not read.`,
      'error',
    );
  }

  private open(project: ProjectSummary): void {
    const play = playOfProject(project, this.options.index());
    if (play === 'damaged') {
      showToast(whyUnreadable(project), 'error');
    } else if (play === 'missing') {
      showToast(whyMissing(project, this.options.index()), 'warning');
    } else {
      this.options.play(play.difficulty, play.replay, play.id, project.meta!.plays.length > 1);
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
          run: () => this.delete([project]),
        },
      ];
    }
    return [
      {
        label: 'Open',
        icon: 'play',
        name: 'open-this-version',
        disabled: typeof playOfProject(project, this.options.index()) === 'string',
        run: () => this.open(project),
      },
      {
        label: 'Rename…',
        icon: 'pencil',
        name: 'rename-project',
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
        run: () => this.delete([project]),
      },
    ];
  }

  /** The names of the play's versions other than `project` (what its new name may not be). */
  private otherNames(project: ProjectSummary): string[] {
    const play = project.meta?.plays[0];
    if (play === undefined || this.projects === null) return [];
    return namesOf(versionsOf(this.projects, play), project.id);
  }

  private rename(project: ProjectSummary): void {
    const meta = project.meta!;
    void askRenameVersion({
      current: meta.name,
      taken: this.otherNames(project),
      submit: async (name) => {
        if (name !== meta.name) await call('projects.rename', { id: project.id, name });
      },
    }).catch((error: unknown) => this.options.onError(error));
  }

  private copy(project: ProjectSummary): void {
    const meta = project.meta!;
    // One id for the dialog: a copy told as failed may have been made, and is then made again.
    const copyId = newProjectId();
    void askCopyVersion({
      title: 'Save a copy as…',
      name: 'copy',
      current: meta.name,
      draft: false,
      taken: [...this.otherNames(project), meta.name],
      goesOn: false,
      submit: async (name) => {
        await call('projects.duplicate', { id: project.id, name, copyId });
      },
    })
      .then((saved) => {
        if (saved !== null) showToast(`Saved a copy as ‘${saved}’`, 'success');
      })
      .catch((error: unknown) => this.options.onError(error));
  }

  private delete(projects: readonly ProjectSummary[]): void {
    if (this.deleting) return;
    askDeleteProjects(projects, this.options.deleting, () => void this.deleteNow(projects));
  }

  /** The list is read once, after the last of them, so that the rows do not go one by one. */
  private async deleteNow(projects: readonly ProjectSummary[]): Promise<void> {
    if (this.deleting) return;
    this.deleting = true;
    const deletion = await deleteEach(projects);
    this.deleting = false;
    if (this.disposed) {
      tellDeleted(deletion, true);
      return;
    }
    // Taken out here too: the list cannot be read again when its drive went meanwhile.
    const gone = new Set([...deletion.moved, ...deletion.alreadyGone].map(({ id }) => id));
    this.projects = this.projects?.filter(({ id }) => !gone.has(id)) ?? null;
    if (this.shown) this.tab.show(this.projects, this.search);
    this.reload();
    tellDeleted(deletion, false);
  }
}
