/**
 * What is done with the versions of a play's project: listing them, saving the open one as a new
 * version, renaming it and opening another in its place, for the project the host keeps
 * (`ProjectHost`).
 */

import { madeByNewer, newProjectId, versionsOf } from '@ord/core';
import type { ProjectMeta, ProjectPlay, ProjectSummary } from '@ord/core';
import type { PlayFacts, TimelineRules } from '@ord/core/edit';
import { IpcCallError, call } from '../../ipc.ts';
import {
  beginFileOperation,
  createProjectNow,
  flushProjects,
  isBeingWritten,
  loadStoredProject,
  writeStatusOf,
} from '../../project/project-files.ts';
import { playerBackgroundDim } from '../../prefs/prefs-store.ts';
import { saveProblem } from '../../save-problems.ts';
import { openProject, projectOf } from '../../project/project.ts';
import type { SceneDefaults, StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { tellMadeInstead } from './made-instead.ts';

const NOT_SWITCHED = {
  missing: 'That version no longer exists.',
  damaged:
    'That version could not be read, so it was set aside (its file was kept beside the others).',
  newer: madeByNewer('This project'),
} as const;

const DRAGGING = 'Finish what is being dragged first';

const MAX_ROUNDS = 5;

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

/** What the operations need of the project host. */
export interface VersionOpsHost {
  readonly play: ProjectPlay;
  readonly ident: FileIdentity;
  readonly scenes: SceneDefaults;
  rules(): Readonly<TimelineRules>;
  /** The studio's state, and the facts of the play it is fitted to; null before the playback has loaded. */
  state(): StudioState | null;
  facts(): Readonly<PlayFacts> | null;
  /** What the list shows of `project`. */
  metaOf(project: StudioProject): ProjectMeta;
  /** Has what no write has taken yet written, unless a Save as is under way. */
  writeUnwritten(state: StudioState): void;
  created(project: StudioProject): void;
  /** Runs `run`, a change of the project that is no edit to keep (the state is fitted or replaced). */
  asFitting(run: () => void): void;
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
  /** The switch asked for last: one that was asked for before does nothing once its version is read. */
  private switching: object | null = null;

  constructor(host: VersionOpsHost) {
    this.h = host;
  }

  get busy(): boolean {
    return this.saving;
  }

  /** Stays in this version, though another one is being read to be opened. */
  stay(): void {
    this.switching = null;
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
    return versionsOf(listed, this.h.play);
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
   * no file to rename: it is made, with that name.
   */
  async rename(name: string): Promise<void> {
    this.stay();
    const wanted = name.trim();
    const { ident } = this.h;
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
    // Those writes failed: they are tried again, the last with the new name.
    if (id === null || !ident.hasFile || (ident.unusable !== null && writeStatusOf(id).edited)) {
      if (this.h.state() === null) throw new Error('The project has not loaded yet');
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
   * Opens the version `id` of the play in the studio, in place of the one open, whose changes are
   * saved as ever until then; the undo history starts again (the two are different files). The
   * studio stays where it was, and says why, when that version cannot be read (its file is set
   * aside) or used (its file is left), or when this one cannot be written. False when the studio was
   * left, or something else asked of the versions, before it was open.
   */
  async switchTo(id: string): Promise<boolean> {
    const state = this.h.state();
    if (state === null) throw new Error('The project has not loaded yet');
    if (this.busy) throw new Error('The project is still being saved');
    if (state.dragging) throw new Error(DRAGGING);
    const mine = {};
    this.switching = mine;
    if (id === this.h.ident.id) return true;
    const goesOn = (): boolean => this.switching === mine;
    try {
      return await this.open(id, state, goesOn);
    } catch (error) {
      if (goesOn()) throw error;
      return false;
    }
  }

  private async open(id: string, state: StudioState, goesOn: () => boolean): Promise<boolean> {
    const { ident } = this.h;
    const stored = await loadStoredProject(id);
    if (stored.status !== 'ok') throw new Error(NOT_SWITCHED[stored.status]);
    const opened = openProject(this.h.scenes, stored.project);
    if (opened.kept === null) {
      throw new Error('That version could not be used; its file is left as it is.');
    }
    // Nothing is awaited between the last check and the change of the state: an edit made there
    // would be in no file.
    for (let round = 0; goesOn(); round++) {
      const { edited, failed } = writeStatusOf(ident.id);
      if (!edited && !this.h.orphaned()) break;
      if (round > 0 && failed) {
        throw new Error(
          `${saveProblem()?.short ?? 'Not saved.'} Fix that before opening another version.`,
        );
      }
      if (round >= MAX_ROUNDS) throw new Error('The project kept changing; try again.');
      await flushProjects();
    }
    if (!goesOn()) return false;
    // A drag begun while the other version was read would go on in that version.
    if (state.dragging) throw new Error(DRAGGING);
    const { project, origin } = projectOf(
      opened,
      this.h.rules(),
      this.h.facts()!,
      playerBackgroundDim(),
    );
    this.h.asFitting(() => state.reset(project));
    ident.id = id;
    ident.name = stored.meta.name;
    ident.createdAt = stored.meta.createdAt;
    ident.hasFile = true;
    ident.unusable = origin === 'rebuilt' ? {} : null;
    ident.storedAt = stored.modifiedAt;
    this.h.changed(true);
    if (ident.unusable !== null) tellMadeInstead('timeline');
    return true;
  }
}
