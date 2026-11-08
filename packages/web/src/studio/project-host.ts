/**
 * The project of a replay (or difficulty) on the player screen, through reloads of the playback:
 * the version of the play that was asked for, else the one saved last, else a draft.
 * Its look (layout, theme, scenes) is known before the playback loads, which the renderer needs
 * to be made (a new project reads the layout preset it starts from first, `ready`); its time line needs the play's facts, so the studio's state (`StudioState`) is made
 * when the playback has loaded (`attach`): from the stored project fitted to the play, or a new
 * one laid out by the rules. A reloaded playback (another skin, intro skipped) fits the same
 * state to the facts it has now. The project is kept as a file of the library (`project-files.ts`)
 * from its first change on, or when it is asked to be kept (`keep`): a play only watched leaves
 * no file (it is a draft, with no id yet), and what it would export is the time line the rules
 * lay out again.
 */

import { freeProjectName, latestVersion, newProjectId, versionNames, versionsOf } from '@ord/core';
import type { ProjectMeta, ProjectPlay, ProjectSummary } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { EditContext, PlayFacts, TimelineRules } from '@ord/core/edit';
import { assetName, knownAssets } from '../assets/asset-catalogue.ts';
import { mediaRows } from './media-rows.ts';
import type { ProjectVideo } from '../playback/video-look.ts';
import type { ReplayInfo } from '@ord/core';
import { playerLabel } from '../library/replay-model.ts';
import { openProject, projectOf, projectPlay } from './project.ts';
import { IpcCallError, call, onEvent } from '../ipc.ts';
import {
  createProjectNow,
  flushProjects,
  holdProjectWrites,
  loadStoredProject,
  onProjectFile,
  saveProject,
  writeStatusOf,
} from './project-files.ts';
import type { ProjectFileEvent } from './project-files.ts';
import { showToast } from '../ui/toast.ts';
import type { OpenedProject, SceneDefaults, StudioProject, TimelineOrigin } from './project.ts';
import type { SaveStatusHost } from './save-status.ts';
import type { VersionFile } from './version-actions.ts';
import { StudioState } from './studio-state.ts';

/** What the project list shows of the play a project is made for. */
export interface PlayDescription {
  /** The play's title (`Artist - Title [Difficulty]`). */
  readonly title: string;
  /** Whose play: `Replay by <player>`, or `Auto`. */
  readonly subtitle: string;
  readonly beatmapMd5: string | null;
}

/**
 * The play on the player screen as a project is made for it: the play itself, and what the
 * project list shows of it (read at every save).
 */
export function projectOfPlay(play: {
  readonly replay: ReplayInfo | null;
  readonly beatmapMd5: string;
  readonly title: string;
}): { play: ProjectPlay; describe: () => PlayDescription } {
  return {
    play:
      play.replay === null ? projectPlay.auto(play.beatmapMd5) : projectPlay.replay(play.replay.id),
    describe: () => ({
      title: play.title,
      subtitle: play.replay === null ? 'Auto' : `Replay by ${playerLabel(play.replay)}`,
      beatmapMd5: play.beatmapMd5,
    }),
  };
}

/** What `attach` found of the project's time line. */
export interface Attached {
  readonly state: StudioState;
  readonly origin: TimelineOrigin;
  /** What laying the look's tracks on a new time line could not do as they have it. */
  readonly notes: readonly string[];
}

/** Gives a new project the look of the layout preset it starts from (see `startNewProject`). */
export type Begin = (opened: OpenedProject) => Promise<OpenedProject>;

export class ProjectHost {
  /** The play the project is made for. */
  readonly play: ProjectPlay;
  /** The version asked to be opened; undefined: the play's latest. */
  private readonly requested: string | undefined;
  /** The project's id: known when it has a file, made at its first write; null for a draft. */
  private projectId: string | null = null;
  /** The version's name; null until it is read, or chosen at the first write. */
  private versionName: string | null = null;
  /** When the version was made; null until it is read, or set at the first write. */
  private createdAt: number | null = null;
  /** Whether the version has a file: a write makes the file when it has not. */
  private hasFile = false;
  /** The names the play's other versions have (read at opening, to choose a free name). */
  private taken: string[] = [];
  private opened: OpenedProject;
  private readonly begin: Begin;
  private starting: Promise<void> | null = null;
  /** When the file the play had at opening was written; null when it had none. */
  private storedModifiedAt: number | null = null;
  private current: StudioState | null = null;
  /** Whether the state is being fitted to the play again: that is not a change to keep. */
  private fitting = false;
  private context: (() => Omit<EditContext, 'facts' | 'frameMs'>) | null = null;
  /** The facts of the play the state is fitted to (the latest attached). */
  private facts: Readonly<PlayFacts> | null = null;
  private readonly rules: () => Readonly<TimelineRules>;
  private readonly frameLength: () => number;
  private readonly scenes: SceneDefaults;
  private readonly describe: () => PlayDescription;
  private readonly listeners = new Set<() => void>();
  /** What the studio's header knows of the project's file. */
  readonly file: SaveStatusHost & VersionFile & { save(): Promise<void> } = {
    id: () => this.projectId,
    name: () => this.name,
    storedAt: () => this.storedModifiedAt,
    onChange: (listener) => this.onChange(listener),
    save: () => this.keep(),
    versions: () => this.versions(),
    saveAs: (name) => this.saveAs(name),
    rename: (name) => this.rename(name),
    switchTo: (id) => this.switchTo(id),
    play: () => {
      const { title, subtitle } = this.describe();
      return { title, subtitle };
    },
  };
  /** A file operation is under way: changes made meanwhile are written once it is over. */
  private operating = false;
  private missed = false;
  private readonly stopFiles: () => void;
  private readonly stopListing: () => void;

  /**
   * `target` names the play, and the version to open (`id`; without one, the play's latest).
   * `describe` gives what the project list shows of the play (read at every save). The stored
   * project is read when the look is first asked for ({@link ready}).
   */
  constructor(
    target: { readonly play: ProjectPlay; readonly id?: string | undefined },
    scenes: SceneDefaults,
    rules: () => Readonly<TimelineRules>,
    frameMs: () => number,
    begin: Begin,
    describe: () => PlayDescription,
  ) {
    this.begin = begin;
    this.describe = describe;
    this.scenes = scenes;
    this.rules = rules;
    this.frameLength = frameMs;
    this.play = target.play;
    this.requested = target.id;
    this.opened = openProject(scenes);
    this.stopFiles = onProjectFile((event) => this.fileEvent(event));
    // The library's projects changed (maybe this version was deleted, from the Projects tab of
    // another window or by hand): the version is looked for when nothing of it waits to be written.
    this.stopListing = onEvent(
      typeof window === 'undefined' ? undefined : window.ord,
      'projects.changed',
      () => void this.checkFile(),
    );
  }

  /** Whether the version's file is still in the library; when it is not, the version is a draft. */
  private async checkFile(): Promise<void> {
    const id = this.projectId;
    if (id === null || !this.hasFile) return;
    const known = (): boolean =>
      !writeStatusOf(id).unwritten &&
      (writeStatusOf(id).savedAt !== null || this.storedModifiedAt !== null);
    if (!known()) return;
    let listed: ProjectSummary[];
    try {
      listed = await call('projects.list', {});
    } catch {
      return;
    }
    // Another operation may have gone on meanwhile (this version was left, or is being written).
    if (this.projectId !== id || this.operating || !known()) return;
    if (!listed.some((entry) => entry.id === id)) this.fileEvent({ kind: 'gone', id });
  }

  /** Stops following the files (the screen is taken down). */
  dispose(): void {
    this.stopFiles();
    this.stopListing();
    this.listeners.clear();
  }

  /** Calls `listener` when the version's id, name or file state changes; returns what stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /** What happened to the file of a version: the name it got, or the file gone. */
  private fileEvent(event: ProjectFileEvent): void {
    if (event.id !== this.projectId) return;
    if (event.kind === 'written') {
      // Only a new file takes the name it was made with: a replaced one keeps the name it has,
      // which a rename may have changed since this write was asked for.
      if (!event.created || event.meta.name === this.versionName) return;
      this.versionName = event.meta.name;
      this.changed();
      return;
    }
    // The version was deleted elsewhere. What the studio has stays in memory as a draft; its next
    // change makes a version of its own, named as a draft's is.
    this.projectId = null;
    this.hasFile = false;
    this.versionName = null;
    this.createdAt = null;
    this.storedModifiedAt = null;
    void call('projects.list', {}).then(
      (listed) => {
        this.taken = versionNames(listed, this.play);
      },
      () => {},
    );
    showToast(
      'This version was deleted. Your changes are kept here; the next edit saves them as a new version.',
      'warning',
    );
    this.changed();
  }

  /**
   * Resolves once the project's look is known: after the stored project has been read, and for a
   * new one the layout preset it starts from. Asked for before the playback loads.
   */
  ready(): Promise<void> {
    // A failed start is not kept: asking again tries again.
    this.starting ??= this.start().catch((error: unknown) => {
      this.starting = null;
      throw error;
    });
    return this.starting;
  }

  private async start(): Promise<void> {
    const listed = await call('projects.list', {});
    this.taken = versionNames(listed, this.play);
    const id = this.requested ?? latestVersion(listed, this.play)?.id ?? null;
    const stored = id === null ? ({ status: 'missing' } as const) : await loadStoredProject(id);
    const damaged = stored.status === 'damaged';
    this.storedModifiedAt = stored.status === 'ok' ? stored.modifiedAt : null;
    // A version that is not there (any more), or was set aside, leaves a draft: it gets an id of
    // its own when it is first written.
    this.projectId = stored.status === 'ok' ? id : null;
    this.hasFile = stored.status === 'ok';
    if (stored.status === 'ok') {
      this.versionName = stored.meta.name;
      this.createdAt = stored.meta.createdAt;
    }
    let opened = openProject(this.scenes, stored.status === 'ok' ? stored.project : null);
    if (stored.status === 'ok' && opened.kept === null) {
      // The file is there but its look cannot be used: it is set aside before a new project is
      // written over it (the version keeps its id and name).
      const { fileName } = await call('projects.setAside', { id: id! });
      this.hasFile = false;
      opened = {
        ...opened,
        notice: `The saved project of this play could not be used, so it starts afresh${fileName === null ? '' : ` (the old file was kept as ${fileName})`}`,
      };
    }
    this.opened = await this.begin(
      damaged
        ? {
            ...opened,
            notice:
              'The saved project of this play could not be read (the file was kept beside it), so it starts afresh',
          }
        : opened,
    );
  }

  /** The project's id; null while it is a draft with no file. */
  get id(): string | null {
    return this.projectId;
  }

  /** The look the video is drawn with: the state's project once there is one. */
  get video(): ProjectVideo {
    if (this.current !== null) return this.current.project;
    return { ...this.opened.look, timeline: null };
  }

  /** The name the header shows: the version's, else (a draft) the play's title. */
  get name(): string {
    return this.versionName ?? this.describe().title;
  }

  /** When the file the play had at opening was written; null when it had none (a draft). */
  get storedAt(): number | null {
    return this.storedModifiedAt;
  }

  /** The project's frame length now, ms. */
  frameMs(): number {
    return this.frameLength();
  }

  /** The state, once the playback has loaded; null before. */
  get state(): StudioState | null {
    return this.current;
  }

  /**
   * The state for a play with `facts`. A first time it is made from the stored project (or a new
   * one); later the state is kept and its time line fitted to the facts, history cleared when
   * that changed anything. `context` gives what edits need of the page (the drawn boxes, the
   * lengths of files), read at every edit.
   */
  attach(
    facts: Readonly<PlayFacts>,
    context: () => Omit<EditContext, 'facts' | 'frameMs'>,
  ): Attached {
    this.context = context;
    this.facts = facts;
    const edit = (): EditContext => ({
      ...this.context!(),
      facts,
      frameMs: this.frameLength(),
      defaultTransition: this.rules().transition,
      defaultCardTransition: this.rules().cardTransition,
    });
    if (this.current === null) {
      const { project, origin, notes } = projectOf(this.opened, this.rules(), facts);
      const state = new StudioState(project, edit);
      state.subscribe((change) => {
        if (change === 'project' && !state.dragging && !this.fitting) this.write(state);
      });
      this.current = state;
      // A time line made again replaces one that could not be used: that file is set aside first.
      if (origin === 'rebuilt') {
        const id = this.projectId;
        if (id !== null) holdProjectWrites(() => call('projects.setAside', { id }));
        this.hasFile = false;
      }
      return { state, origin, notes };
    }
    const state = this.current;
    const { project, origin, notes } = projectOf(
      {
        look: state.committed,
        rules: null,
        tracks: null,
        notice: null,
        kept: {
          timeline: state.committed.timeline,
          inOut: state.committed.inOut,
          media: state.committed.media,
          thumbnailSource: state.committed.thumbnailSource,
        },
        thumbnailSource: state.committed.thumbnailSource,
      },
      this.rules(),
      facts,
    );
    state.rebase(edit);
    if (origin !== 'kept') {
      this.fitting = true;
      try {
        state.reset(project);
      } finally {
        this.fitting = false;
      }
    }
    return { state, origin, notes };
  }

  /**
   * Writes the project as it is now, though it was not changed (it is exported as a file), and
   * resolves when the write has been tried. Nothing before the playback has loaded.
   */
  keep(): Promise<void> {
    if (this.current === null) return Promise.resolve();
    this.write(this.current);
    return flushProjects();
  }

  /**
   * The project as the studio has it now, as plain data (what a file of it would hold), with its
   * id (null for a draft) and what the list shows of it; null before the playback has loaded.
   */
  snapshot(): { id: string | null; meta: ProjectMeta; project: unknown } | null {
    if (this.current === null) return null;
    return {
      id: this.projectId,
      meta: this.metaOf(this.current.committed),
      project: JSON.parse(JSON.stringify(this.current.committed)) as unknown,
    };
  }

  /**
   * The versions of the play the library has now, the one saved last first (the one open among
   * them, if it has a file).
   */
  async versions(): Promise<ProjectSummary[]> {
    const listed = await call('projects.list', {});
    this.taken = versionNames(listed, this.play);
    return versionsOf(listed, this.play);
  }

  /**
   * Saves the project as a new version called `name` (the user's choice, checked against the
   * play's other versions; a refusal rejects and leaves things as they were): the waiting
   * writes of this version are written first, then the project as it is now is written under a
   * new id, and the studio goes on with that version. Its undo history is kept.
   */
  async saveAs(name: string): Promise<void> {
    const state = this.current;
    if (state === null) throw new Error('The project has not loaded yet');
    this.operating = true;
    try {
      await flushProjects();
      const id = newProjectId();
      const project = state.committed;
      const meta = { ...this.metaOf(project), name: name.trim(), createdAt: Date.now() };
      await createProjectNow(id, meta, project);
      this.projectId = id;
      this.versionName = meta.name;
      this.createdAt = meta.createdAt;
      this.hasFile = true;
      this.storedModifiedAt = meta.createdAt;
      this.taken = [...this.taken, meta.name];
      this.changed();
    } finally {
      this.endOperation(state);
    }
  }

  /**
   * Gives the version the name `name` (the user's choice, checked like Save as's). A draft has
   * no file to rename: it is made, with that name.
   */
  async rename(name: string): Promise<void> {
    const wanted = name.trim();
    const id = this.projectId;
    if (id === null || !this.hasFile) {
      if (this.current === null) throw new Error('The project has not loaded yet');
      this.versionName = wanted;
      await this.keep();
      this.changed();
      return;
    }
    if (wanted === this.versionName) return;
    try {
      const renamed = await call('projects.rename', { id, name: wanted });
      if (this.projectId !== id) return;
      this.versionName = renamed.meta?.name ?? wanted;
      this.changed();
    } catch (error) {
      // Deleted elsewhere since it was opened: it is a draft now, as at a write that finds it gone.
      if (!(error instanceof IpcCallError) || error.code !== 'NOT_FOUND') throw error;
      this.fileEvent({ kind: 'gone', id });
    }
  }

  /**
   * Opens the version `id` of the play in the studio, in place of the one open: what waits to be
   * written of this one is written first, and the studio's undo history starts again (the two
   * are different files). A version that cannot be read or used is set aside and told, and the
   * studio stays where it was.
   */
  async switchTo(id: string): Promise<void> {
    const { current: state, facts } = this;
    if (state === null || facts === null) throw new Error('The project has not loaded yet');
    if (state.dragging) throw new Error('Finish what is being dragged first');
    if (id === this.projectId) return;
    this.operating = true;
    try {
      await flushProjects();
      const stored = await loadStoredProject(id);
      if (stored.status !== 'ok') {
        throw new Error(
          stored.status === 'missing'
            ? 'That version no longer exists.'
            : 'That version could not be read, so it was set aside (its file was kept beside the others).',
        );
      }
      const opened = openProject(this.scenes, stored.project);
      if (opened.kept === null) {
        await call('projects.setAside', { id });
        throw new Error('That version could not be used, so it was set aside.');
      }
      const { project, origin } = projectOf(opened, this.rules(), facts);
      // A time line that cannot be used is made again, and its file set aside before that is written.
      if (origin === 'rebuilt') holdProjectWrites(() => call('projects.setAside', { id }));
      this.fitting = true;
      try {
        state.reset(project);
      } finally {
        this.fitting = false;
      }
      this.projectId = id;
      this.versionName = stored.meta.name;
      this.createdAt = stored.meta.createdAt;
      this.hasFile = origin !== 'rebuilt';
      this.storedModifiedAt = stored.modifiedAt;
      // What was changed on the other version before it went is in its file.
      this.missed = false;
      this.changed();
    } finally {
      this.endOperation(state);
    }
  }

  /** A file operation is over: what changed meanwhile is written now. */
  private endOperation(state: StudioState): void {
    this.operating = false;
    if (!this.missed) return;
    this.missed = false;
    this.write(state);
  }

  /** What the list shows of the project `project`: the version's name (that it would get, for a draft), the play and the project's size. */
  private metaOf(project: StudioProject): ProjectMeta {
    const play = this.describe();
    return {
      name: this.versionName ?? freeProjectName(play.title, this.taken),
      plays: [this.play],
      title: play.title,
      subtitle: play.subtitle,
      beatmapMd5: play.beatmapMd5,
      durationMs: Math.round(timelineEnd(project.timeline)),
      mediaCount: mediaRows(project, knownAssets(), assetName).length,
      createdAt: this.createdAt ?? Date.now(),
    };
  }

  private write(state: StudioState): void {
    if (this.operating) {
      this.missed = true;
      return;
    }
    // The first write makes the version: its id, name and time are fixed from here on.
    this.projectId ??= newProjectId();
    const meta = this.metaOf(state.committed);
    this.versionName = meta.name;
    this.createdAt = meta.createdAt;
    saveProject(this.projectId, meta, state.committed, !this.hasFile);
    this.hasFile = true;
  }
}
