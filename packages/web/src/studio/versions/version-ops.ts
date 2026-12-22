/**
 * What is done with the versions of a play's project: listing them, saving the open one as a new
 * version, renaming it and opening another in its place. They are file operations on the project
 * the host keeps (`ProjectHost`): while one is under way, the host does not write the project, and
 * what changed meanwhile is written once it is over.
 */

import { newProjectId, versionsOf } from '@ord/core';
import type { ProjectMeta, ProjectPlay, ProjectSummary } from '@ord/core';
import type { PlayFacts, TimelineRules } from '@ord/core/edit';
import { IpcCallError, call } from '../../ipc.ts';
import {
  createProjectNow,
  flushProjects,
  isBeingWritten,
  loadStoredProject,
  writeStatusOf,
} from '../../project/project-files.ts';
import { playerBackgroundDim } from '../../prefs/prefs-store.ts';
import { openProject, projectOf } from '../../project/project.ts';
import type { SceneDefaults, StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { tellMadeInstead } from './made-instead.ts';

/** Why another version is not opened in the middle of an edit. */
const DRAGGING = 'Finish what is being dragged first';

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
   * The project of the file, or its time line (or that of a write on its way to it), could not be
   * used, and the studio shows one made new. The file stays as it is until something is written: it
   * is set aside then, and a new one made. Another object each time that happens (`setAside` of
   * `saveProject`), until the new file is there; null when the file is the project the studio shows.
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
  /** Writes the project as it is now (the host's write, whether or not an operation is under way). */
  queueWrite(state: StudioState, keepTime: boolean): void;
  /** The version open now has a file, which holds `project`. */
  created(state: StudioState, project: StudioProject): void;
  /** Runs `run`, a change of the project that is no edit to keep (the state is fitted or replaced). */
  asFitting(run: () => void): void;
  /** A listing of the library was read: the names of the play's versions, and this one's own. */
  seeListing(listed: readonly ProjectSummary[]): void;
  /** The version was found deleted elsewhere. */
  gone(id: string): void;
  /** Writes the project as it is now and resolves when that has been tried. */
  keep(): Promise<void>;
  /** Writes what the studio holds as a new version, when no file holds it (its version was deleted). */
  keepOrphan(): void;
  changed(switched?: boolean): void;
}

/** How many times the changes made while another version is read are written before it gives up. */
const MAX_ROUNDS = 5;

export class VersionOps {
  private readonly h: VersionOpsHost;
  /** A file operation is under way: changes made meanwhile are written once it is over. */
  private operating = false;
  private missed = false;
  /** Among what was missed there is an edit of the user's (not only a measure kept with the project). */
  private missedEdit = false;

  constructor(host: VersionOpsHost) {
    this.h = host;
  }

  /** Whether the host is to hold back a write of the project (and be told when to make it). */
  deferWrite(keepTime: boolean): boolean {
    if (!this.operating) return false;
    this.missed = true;
    if (!keepTime) this.missedEdit = true;
    return true;
  }

  /** Writes what was missed, as the edit it holds, or as no edit when there was none. */
  private writeMissed(state: StudioState): void {
    const keepTime = !this.missedEdit;
    this.missed = false;
    this.missedEdit = false;
    this.h.queueWrite(state, keepTime);
  }

  /** Whether an operation is under way. */
  get busy(): boolean {
    return this.operating;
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
    this.operating = true;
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
      this.h.created(state, project);
      this.h.changed();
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
   * Opens the version `id` of the play in the studio, in place of the one open: what waits to be
   * written of this one is written first, and the studio's undo history starts again (the two
   * are different files). A version that cannot be read (its file is set aside) or used (its file
   * is left) is told, and the studio stays where it was.
   */
  async switchTo(id: string): Promise<void> {
    const state = this.h.state();
    const facts = this.h.facts();
    if (state === null || facts === null) throw new Error('The project has not loaded yet');
    if (state.dragging) throw new Error(DRAGGING);
    const { ident } = this.h;
    if (id === ident.id) return;
    this.operating = true;
    try {
      // A version deleted elsewhere, with changes only in memory, is written as a new version.
      this.h.keepOrphan();
      await flushProjects();
      const stored = await loadStoredProject(id);
      if (stored.status !== 'ok') {
        throw new Error(
          stored.status === 'missing'
            ? 'That version no longer exists.'
            : 'That version could not be read, so it was set aside (its file was kept beside the others).',
        );
      }
      const opened = openProject(this.h.scenes, stored.project);
      if (opened.kept === null) {
        throw new Error('That version could not be used; its file is left as it is.');
      }
      // What was changed on this version while the other was read is written to this one first,
      // until nothing more comes (the state is replaced in the same turn the last check is made).
      for (let round = 0; this.missed; round++) {
        if (round >= MAX_ROUNDS) throw new Error('The project kept changing; try again.');
        this.writeMissed(state);
        await flushProjects();
      }
      // A drag begun while the other version was read would go on in that version.
      if (state.dragging) throw new Error(DRAGGING);
      const { project, origin } = projectOf(opened, this.h.rules(), facts, playerBackgroundDim());
      this.h.asFitting(() => state.reset(project));
      ident.id = id;
      ident.name = stored.meta.name;
      ident.createdAt = stored.meta.createdAt;
      ident.hasFile = true;
      ident.unusable = origin === 'rebuilt' ? {} : null;
      ident.storedAt = stored.modifiedAt;
      this.h.changed(true);
      if (ident.unusable !== null) tellMadeInstead('timeline');
    } finally {
      this.endOperation(state);
    }
  }

  /** A file operation is over: what changed meanwhile is written now. */
  private endOperation(state: StudioState): void {
    this.operating = false;
    if (!this.missed) return;
    this.writeMissed(state);
  }
}
