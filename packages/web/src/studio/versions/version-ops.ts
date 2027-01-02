/**
 * What is done with the versions of a play's project: listing them, saving the open one as a new
 * version, renaming it and opening another in its place, for the project the host keeps
 * (`ProjectHost`).
 */

import {
  madeByNewer,
  namesOf,
  newProjectId,
  samePlays,
  shapeOfVersion,
  verticalVersionName,
  versionsOf,
} from '@ord/core';
import type { FrameShape, ProjectMeta, ProjectPlay, ProjectSummary } from '@ord/core';
import { leftPlayOf, lookOfTwoPlays } from '@ord/core/edit';
import type { EditTimeline, PlaysFacts, TimelineRules } from '@ord/core/edit';
import { IpcCallError, call } from '../../ipc.ts';
import {
  beginFileOperation,
  createProjectNow,
  flushProjects,
  isBeingWritten,
  loadStoredProject,
  renameSetAside,
  waitsToSetAside,
  writeStatusOf,
} from '../../project/project-files.ts';
import { missingReplay } from '../../project/missing-replay.ts';
import { playerBackgroundDim } from '../../prefs/prefs-store.ts';
import { isRefusedWrite, whyNotSaved } from '../../save-problems.ts';
import { openProject } from '../../project/project.ts';
import { projectOf } from '../../project/project-of.ts';
import type { Beside, OpenedProject, SceneDefaults, StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { createdNotOpened } from '../../messages.ts';
import { playerNames } from '../../ui/replay-names.ts';
import type { NamedReplay } from '../../ui/replay-names.ts';
import type { Asked, VerticalStart, VerticalVersion } from './file-host.ts';
import { tellMadeInstead } from './made-instead.ts';

const NOT_SWITCHED = {
  missing: 'That version no longer exists.',
  damaged:
    'That version could not be read, so it was set aside (its file was kept beside the others).',
  newer: madeByNewer('This project'),
} as const;

const DRAGGING = 'Finish what is being dragged first';

const MAX_ROUNDS = 5;
const KEPT_CHANGING = 'The project kept changing; try again.';

/** Which file the open project is, and what is known of it. */
export interface FileIdentity {
  /** The project's id: known when it has a file, made at its first write; null for a draft. */
  id: string | null;
  /** The version's name; null until it is read, or chosen at the first write. */
  name: string | null;
  /** When the version was made; null until it is read, or set at the first write. */
  createdAt: number | null;
  /** Whether the version has a file: a write makes the file when it has not. */
  hasFile: boolean;
  /**
   * Not null: the file could not be used, and stays as it is until a write sets it aside. Another
   * object each time that happens (see `setAside` of `saveProject`).
   */
  unusable: object | null;
  /** When the file the play had at opening was written; null when it had none. */
  storedAt: number | null;
}

/** The project is a draft from now on: it has no file. */
export function becomeDraft(ident: FileIdentity): void {
  ident.id = null;
  ident.name = null;
  ident.createdAt = null;
  ident.hasFile = false;
  ident.unusable = null;
  ident.storedAt = null;
}

/** What the operations need of the project host. */
export interface VersionOpsHost {
  readonly play: ProjectPlay;
  readonly ident: FileIdentity;
  readonly scenes: SceneDefaults;
  rules(): Readonly<TimelineRules>;
  /** The studio's state, and the facts of the play it is fitted to; null before the playback has loaded. */
  state(): StudioState | null;
  facts(): PlaysFacts | null;
  /** The second play a time line made again has; absent: the project has one play. */
  again(): Beside | undefined;
  shape(): FrameShape;
  /** What the list shows of `project`. */
  metaOf(project: StudioProject): ProjectMeta;
  /** The replays of the plays of `timeline`, the first's first; none of Auto's. */
  replaysOf(timeline: EditTimeline): NamedReplay[];
  /** Has what no write has taken yet written, unless a Save as is under way. */
  writeUnwritten(state: StudioState): void;
  created(project: StudioProject): void;
  /** What a new project of the play starts with, `beside` another when there is one. */
  beginNew(beside: Beside | undefined): Promise<OpenedProject>;
  /**
   * Puts the project `opened` in place of the open one, with the file `file` (absent: none); the play
   * is loaded for it.
   */
  startOver(opened: OpenedProject, file?: FileIdentity): void;
  /** Runs `run`, a change of the project that is no edit to keep (the state is fitted or replaced). */
  asFitting(run: () => void): void;
  /** The state is now what `file` was read as: what it has besides (found at opening) is written. */
  madeFrom(file: OpenedProject['kept']): void;
  /** A listing of the library was read: the names of the play's versions, and this one's own. */
  seeListing(listed: readonly ProjectSummary[]): void;
  /** The version was found deleted elsewhere. */
  gone(id: string): void;
  /** Writes the project as it is now and resolves when that has been tried. */
  keep(): Promise<void>;
  /** Whether no file holds what the studio does: a write of an edit found its version deleted. */
  orphaned(): boolean;
  changed(switched?: boolean): void;
}

export class VersionOps {
  private readonly h: VersionOpsHost;
  /**
   * A Save as is under way: what is changed meanwhile belongs to the new version, or to this one
   * when that is refused, so nothing is written until it is over.
   */
  private saving = false;
  /** What was asked of the versions last: what was asked before it does nothing more. */
  private asked: object | null = null;
  /** The vertical version being made; the next one asked for waits, so that it finds this one. */
  private creating: Promise<unknown> = Promise.resolve();

  constructor(host: VersionOpsHost) {
    this.h = host;
  }

  get busy(): boolean {
    return this.saving;
  }

  ask(): Asked {
    const mine = {};
    this.asked = mine;
    return () => this.asked === mine;
  }

  stay(): void {
    this.asked = null;
  }

  /** The screen is taken down: a later one may open this version, so it is given what changed. */
  dispose(): void {
    this.stay();
    this.saving = false;
    const state = this.h.state();
    if (state !== null) this.h.writeUnwritten(state);
  }

  /**
   * The versions of the play the library has now, the one saved last first (the one open among
   * them, if it has a file).
   */
  async versions(): Promise<ProjectSummary[]> {
    const listed = await call('projects.list', {});
    this.h.seeListing(listed);
    return versionsOf(listed, this.h.play).map((version) => {
      // A file whose first line lost the shape is listed as horizontal: the open project knows.
      if (version.id !== this.h.ident.id || shapeOfVersion(version) === this.h.shape()) {
        return version;
      }
      const { shape: _, ...rest } = version;
      return this.h.shape() === 'vertical' ? { ...rest, shape: 'vertical' as const } : rest;
    });
  }

  /**
   * Saves the project as a new version called `name` (the user's choice, checked against the
   * play's other versions; a refusal rejects and leaves things as they were): the waiting
   * writes of this version are written first, then the project as it is now is written under a
   * new id, and the studio goes on with that version. Its undo history is kept.
   */
  async saveAs(name: string): Promise<void> {
    const state = this.h.state();
    if (state === null) throw new Error('The project has not loaded yet');
    const { ident } = this.h;
    this.stay();
    this.saving = true;
    const ended = beginFileOperation();
    try {
      await flushProjects();
      const id = newProjectId();
      const project = state.committed;
      const meta = { ...this.h.metaOf(project), name: name.trim(), createdAt: Date.now() };
      await createProjectNow(id, meta, project);
      ident.id = id;
      ident.name = meta.name;
      ident.createdAt = meta.createdAt;
      ident.hasFile = true;
      ident.unusable = null;
      ident.storedAt = meta.createdAt;
      this.h.created(project);
      this.h.changed();
    } finally {
      this.saving = false;
      this.h.writeUnwritten(state);
      ended();
    }
  }

  /**
   * Gives the version the name `name` (the user's choice, checked like Save as's). A draft has
   * no file to rename: it is made, with that name. `asked`: a switch asked for before goes on.
   */
  async rename(name: string, asked: 'keep' | 'drop' = 'drop'): Promise<void> {
    const wanted = name.trim();
    const { ident } = this.h;
    if (asked === 'drop') this.stay();
    // A write that makes the file is on its way: it carries the name it was asked with, which a
    // rename now would not change (the file keeps its name). It is waited for, then the file is
    // renamed. So is what waits for the file of a project that could not be used: edits of the one
    // made in its place, or only edits from before that, which that file is to keep.
    if (
      ident.id !== null &&
      (ident.unusable !== null || (!ident.hasFile && isBeingWritten(ident.id)))
    ) {
      await flushProjects();
    }
    const id = ident.id;
    // Those writes failed: they are tried again, the last with the new name. Edits from before the
    // time line was made again only wait for the file, which is renamed.
    if (
      id === null ||
      !ident.hasFile ||
      (ident.unusable !== null && waitsToSetAside(id, ident.unusable))
    ) {
      if (this.h.state() === null) throw new Error('The project has not loaded yet');
      // The write that sets the file aside takes the name the file has.
      if (id !== null && ident.hasFile) await this.renameFile(id, wanted);
      ident.name = wanted;
      await this.h.keep();
      this.h.changed();
      return;
    }
    if (wanted === ident.name) return;
    try {
      const renamed = await call('projects.rename', { id, name: wanted });
      if (ident.id !== id) return;
      ident.name = renamed.meta?.name ?? wanted;
      this.h.changed();
    } catch (error) {
      // Deleted elsewhere since it was opened: it is a draft now, as at a write that finds it gone.
      if (!(error instanceof IpcCallError) || error.code !== 'NOT_FOUND') throw error;
      this.h.gone(id);
    }
  }

  /**
   * Renames the file of `id` unless it was set aside already. A folder that refuses the writes
   * refuses the rename too: the write that sets the file aside then makes the new one with `name`.
   */
  private async renameFile(id: string, name: string): Promise<void> {
    let renamed = true;
    try {
      await call('projects.rename', { id, name });
    } catch (error) {
      const gone = error instanceof IpcCallError && error.code === 'NOT_FOUND';
      if (!gone && !isRefusedWrite(error)) throw error;
      renamed = gone;
    }
    renameSetAside(id, name, renamed);
  }

  private ready(): StudioState {
    const state = this.h.state();
    if (state === null) throw new Error('The project has not loaded yet');
    if (this.busy) throw new Error('The project is still being saved');
    if (state.dragging) throw new Error(DRAGGING);
    return state;
  }

  /** Whether `version` is of the very plays the open one is of. */
  hasPlaysOf({ meta }: Pick<ProjectSummary, 'meta'>): boolean {
    const state = this.h.state();
    if (state === null || meta === null) return false;
    return samePlays(meta.plays, this.h.metaOf(state.committed).plays);
  }

  /** `opened` as the studio has it for the play loaded. */
  private fitted(opened: OpenedProject): ReturnType<typeof projectOf> {
    const { first, others } = this.h.facts()!;
    return projectOf(opened, this.h.rules(), first, playerBackgroundDim(), others, this.h.again());
  }

  private hasUnwritten(): boolean {
    return writeStatusOf(this.h.ident.id).edited || this.h.orphaned();
  }

  /** Tries to write the edits of the open version; false when `goesOn` ended meanwhile. */
  private async writeRound(round: number, goesOn: Asked): Promise<boolean> {
    if (round > 0 && writeStatusOf(this.h.ident.id).failed) {
      throw new Error(whyNotSaved('Fix that before opening another version.'));
    }
    if (round >= MAX_ROUNDS) throw new Error(KEPT_CHANGING);
    await flushProjects();
    return goesOn();
  }

  /**
   * Writes the edits of the open version before another project takes its place; false when `goesOn`
   * ended meanwhile. Nothing may be awaited between this and the change: an edit made there would
   * be in no file.
   */
  private async writtenBefore(state: StudioState, goesOn: Asked): Promise<boolean> {
    for (let round = 0; this.hasUnwritten(); round++) {
      if (!(await this.writeRound(round, goesOn))) return false;
    }
    // A drag begun meanwhile would go on in the other project.
    if (state.dragging) throw new Error(DRAGGING);
    return true;
  }

  /** What a new project of the same plays is made of, in the look and on the sides of `project`. */
  private besideOf(project: StudioProject): Beside | undefined {
    const { timeline } = project;
    const second = timeline.others?.[0];
    if (second === undefined) return undefined;
    const [first = '', other = ''] = playerNames(this.h.replaysOf(timeline));
    return {
      replay: second.replay,
      players: [first, other],
      look: lookOfTwoPlays(timeline),
      left: leftPlayOf(timeline),
    };
  }

  async startHorizontal(asked?: Asked): Promise<boolean> {
    const state = this.ready();
    const goesOn = asked ?? this.ask();
    const { songOffsetMs } = state.committed;
    const opened = await this.h.beginNew(this.besideOf(state.committed));
    if (!goesOn() || !(await this.writtenBefore(state, goesOn))) return false;
    this.h.startOver({ ...opened, songOffsetMs });
    return true;
  }

  async createVertical(start: VerticalStart, asked?: Asked): Promise<VerticalVersion | null> {
    this.ready();
    const goesOn = asked ?? this.ask();
    await this.creating;
    if (!goesOn()) return null;
    const making = this.makeVertical(start, goesOn);
    this.creating = making.catch(() => undefined);
    const made = await making;
    if (made === null || !goesOn()) return made && { ...made, opened: false };
    try {
      return { ...made, opened: await this.switchTo(made.id, goesOn) };
    } catch (error) {
      if (!made.created) throw error;
      throw createdNotOpened(made.name, error);
    }
  }

  /** The vertical version of the play: the one it has, else a new one made by `start`. */
  private async makeVertical(
    start: VerticalStart,
    goesOn: Asked,
  ): Promise<{ id: string; name: string; created: boolean; notes: readonly string[] } | null> {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const state = this.ready();
      await start.prepare();
      if (!goesOn()) return null;
      for (let tries = 0; this.hasUnwritten(); tries++) {
        if (!(await this.writeRound(tries, goesOn))) return null;
      }
      const listed = await this.versions();
      if (!goesOn()) return null;
      const there = listed.find(
        (version) => version.shape === 'vertical' && this.hasPlaysOf(version),
      );
      if (there !== undefined) {
        return { id: there.id, name: there.meta!.name, created: false, notes: [] };
      }
      this.ready();
      // An edit made meanwhile has to be written first.
      if (this.hasUnwritten()) continue;
      const made = start.make(state.committed);
      const { origin } = this.fitted(openProject(this.h.scenes, made.project));
      if (origin !== 'kept' && origin !== 'fitted') {
        throw new Error('The vertical version could not be made from this project.');
      }
      const id = newProjectId();
      const name = verticalVersionName(this.h.metaOf(state.committed).name, namesOf(listed));
      const meta = { ...this.h.metaOf(made.project), name, createdAt: Date.now() };
      const ended = beginFileOperation();
      try {
        await createProjectNow(id, meta, made.project);
      } finally {
        ended();
      }
      return { id, name, created: true, notes: made.notes };
    }
    throw new Error(KEPT_CHANGING);
  }

  /**
   * Opens the version `id` of the play in the studio, in place of the one open, whose changes are
   * saved as ever until then; the undo history starts again (the two are different files). The
   * studio stays where it was, and says why, when that version cannot be read (its file is set
   * aside) or used (its file is left), or when this one cannot be written. False when the studio was
   * left, or something else asked of the versions, before it was open; a file set aside is told even then.
   */
  async switchTo(id: string, asked?: Asked): Promise<boolean> {
    const state = this.ready();
    const goesOn = asked ?? this.ask();
    if (id === this.h.ident.id) return true;
    const { ident } = this.h;
    const stored = await loadStoredProject(id).catch((error: unknown) => {
      if (goesOn()) throw error;
      return null;
    });
    if (stored?.status === 'damaged') throw new Error(NOT_SWITCHED.damaged);
    if (stored === null || !goesOn()) return false;
    if (stored.status !== 'ok') throw new Error(NOT_SWITCHED[stored.status]);
    const opened = openProject(this.h.scenes, stored.project);
    if (opened.kept === null) {
      throw new Error('That version could not be used; its file is left as it is.');
    }
    const { meta } = stored;
    const file: FileIdentity = {
      id,
      name: meta.name,
      createdAt: meta.createdAt,
      hasFile: true,
      unusable: null,
      storedAt: stored.modifiedAt,
    };
    if (!this.hasPlaysOf(stored)) {
      const missing = await missingReplay(meta);
      if (missing !== null) throw new Error(missing);
      if (!goesOn() || !(await this.writtenBefore(state, goesOn))) return false;
      this.h.startOver(opened, file);
      return true;
    }
    if (!(await this.writtenBefore(state, goesOn))) return false;
    const { project, origin } = this.fitted(opened);
    this.h.asFitting(() => state.reset(project));
    Object.assign(ident, file, { unusable: origin === 'rebuilt' ? {} : null });
    this.h.changed(true);
    this.h.madeFrom(opened.kept);
    if (ident.unusable !== null) tellMadeInstead('timeline');
    return true;
  }
}
