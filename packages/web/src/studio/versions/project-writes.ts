import { newProjectId } from '@ord/core';
import type { ProjectMeta } from '@ord/core';
import { flushProjects, saveProject, writeStatusOf } from '../../project/project-files.ts';
import type { StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { FileIdentity } from './version-ops.ts';
import { WrittenParts } from './written-parts.ts';

/** How many more flushes a save asked for makes for what came while it wrote (see `keep`). */
const KEEP_ROUNDS = 2;

/** Whether the file `id` has a change waiting that a write has not failed on. */
function hasWaitingWrite(id: string | null): boolean {
  const status = writeStatusOf(id);
  return status.unwritten && !status.failed;
}

interface ProjectWritesHost {
  readonly ident: FileIdentity;
  /** Whether a Save as is under way. */
  busy(): boolean;
  metaOf(project: StudioProject): ProjectMeta;
  /** A write is about to be queued: the project has an id from here on. */
  queued(): void;
}

/** When the project of a `ProjectHost` is written to its file, and with what set aside. */
export class ProjectWrites {
  private readonly h: ProjectWritesHost;
  /** Whether the state is being fitted to the play again: that is not a change to keep. */
  private fitting = false;
  private written: WrittenParts | null = null;
  /**
   * An edit a Save as held back when the time line was made again: what the version had then, with
   * the file to set aside before it (`before`), written once the Save as is over. `after` is what
   * the time line made again was to set aside, which the version still has when the Save as failed.
   */
  private held: { project: StudioProject; before: object | null; after: object | null } | null =
    null;

  constructor(host: ProjectWritesHost) {
    this.h = host;
  }

  /** `state` was made from `file`, what the file has (null: there is none). */
  begin(state: StudioState, file: Pick<StudioProject, 'songOffsetMs'> | null): void {
    this.written = new WrittenParts(state.committed, file ?? undefined);
  }

  clear(): void {
    this.written = null;
  }

  /** The file has `project`. */
  created(project: StudioProject): void {
    this.written!.wrote(project);
  }

  /**
   * The time line of `state` is about to be made again: what the file has, or gets by the writes
   * that wait, is kept beside the one made in its place. Gives whether there is a file to keep.
   */
  madeAgain(state: StudioState): boolean {
    const { ident } = this.h;
    const missed = this.h.busy() && this.written!.unwritten(state.committed) === 'edited';
    const before = ident.unusable;
    const has = ident.id !== null;
    if (has) ident.unusable = {};
    if (missed) this.held = { project: state.committed, before, after: ident.unusable };
    return has;
  }

  /** Runs `run`, a change of the project that is no edit of the user's, so nothing is written for it. */
  asFitting(state: StudioState, run: () => void): void {
    const { committed, lineage } = state;
    this.fitting = true;
    try {
      run();
    } finally {
      this.fitting = false;
    }
    if (state.lineage === lineage) this.written!.fitted(committed, state.committed);
    else this.written!.wrote(state.committed);
    this.writeUnwritten(state);
  }

  writeUnwritten(state: StudioState): void {
    if (state.dragging || this.fitting) return;
    if (this.held !== null && !this.h.busy()) this.writeHeld();
    const { ident } = this.h;
    const part = this.written!.unwritten(state.committed);
    if (part === 'edited') this.write(state, false);
    // A measure must not make a file, nor replace one that could not be used: the next edit takes it.
    else if (part !== null && ident.hasFile && ident.unusable === null) {
      this.write(state, true, part === 'found');
    }
  }

  /** Writes the project as it is now and resolves when the write has been tried. */
  async keep(state: StudioState): Promise<void> {
    this.write(state, false);
    const { id } = this.h.ident;
    await flushProjects();
    // A measure of the loudness that came while the file was being made is written once the file
    // exists, and a save is not done before it is: the header would say "Saved" for a project
    // that still has a write waiting.
    for (let round = 0; round < KEEP_ROUNDS && hasWaitingWrite(id); round++) {
      await flushProjects();
    }
  }

  /** Writes the project, a moment from now, unless a Save as is under way (what is unwritten is written after it). */
  private write(state: StudioState, keepTime: boolean, quiet = false): void {
    if (!this.h.busy()) this.queueWrite(state, keepTime, quiet);
  }

  /** The time line made again sets the held edit aside, as when nothing was held back. */
  private writeHeld(): void {
    const { project, before, after } = this.held!;
    const { ident } = this.h;
    this.held = null;
    // A draft whose Save as failed: no file is to keep what it had, as at any draft's.
    if (ident.id === null) return;
    this.queueProject(project, ident.unusable === after ? before : null);
    ident.unusable = {};
  }

  queueWrite(state: StudioState, keepTime = false, quiet = false): void {
    this.queueProject(state.committed, this.h.ident.unusable, keepTime, quiet);
  }

  private queueProject(
    project: StudioProject,
    setAside: object | null,
    keepTime = false,
    quiet = false,
  ): void {
    const { ident } = this.h;
    // The first write makes the version: its id, name and time are fixed from here on.
    ident.id ??= newProjectId();
    this.h.queued();
    const meta = this.h.metaOf(project);
    ident.name = meta.name;
    ident.createdAt = meta.createdAt;
    this.written!.wrote(project);
    const create = !ident.hasFile || setAside !== null;
    saveProject(ident.id, meta, project, create, keepTime, setAside, quiet);
  }
}
