/**
 * What the studio's header and dialogs know of the project's file, which the project host gives:
 * the save state's facts, and the operations on the play's versions.
 */

import type { FrameShape, ProjectSummary } from '@ord/core';
import type { StudioProject } from '../../project/project.ts';

/** What the project can tell the header. */
export interface SaveStatusHost {
  /** The id of the project's file; null while it is a draft with none. */
  id(): string | null;
  /** The project's name (the play's title, for a draft). */
  name(): string;
  /** When the file the play had at opening was written; null when it had none. */
  storedAt(): number | null;
  /** Calls `listener` when the name, the file or its time changes; returns what stops it. */
  onChange(listener: () => void): () => void;
}

/** A way to make a vertical project of a horizontal one. */
export interface VerticalStart {
  readonly name: string;
  /** Reads what {@link make} needs of `project`. */
  prepare(project: StudioProject): Promise<void>;
  /** Null when something it reads was not prepared: the project is not the one prepared for. */
  make(project: StudioProject): VerticalMade | null;
}

export interface VerticalStarts {
  /** The default first. */
  readonly starts: readonly VerticalStart[];
  /** Why the layout preset chosen for vertical versions is not among them; null when nothing is to be told. */
  readonly notice: string | null;
}

export interface VerticalMade {
  readonly project: StudioProject;
  /** What could not be done as the start has it. */
  readonly notes: readonly string[];
}

/** What came of asking for a vertical version. */
export interface VerticalVersion {
  readonly name: string;
  /** False: the play had one already, and that one was opened. */
  readonly created: boolean;
  /** False: something else was asked of the versions before it was open. */
  readonly opened: boolean;
  readonly notes: readonly string[];
}

/** Whether something asked of the versions is still what was asked for last. */
export type Asked = () => boolean;

/** What the dialogs need of the project's file. */
export interface VersionFile extends Pick<SaveStatusHost, 'id' | 'name'> {
  /** The play's versions in the library now, the one saved last first. */
  versions(): Promise<ProjectSummary[]>;
  /** Saves the project as a new version called `name` and goes on in it; rejects when refused. */
  saveAs(name: string): Promise<void>;
  /** Gives the version the name `name`; rejects when refused. */
  rename(name: string): Promise<void>;
  /** Asks something of the versions, in place of what was asked before: a switch, a vertical version. */
  ask(): Asked;
  /**
   * Opens the version `id` in place of the open one; rejects when it cannot be, false when it was
   * given up. `asked`: it is part of what was asked with {@link ask}.
   */
  switchTo(id: string, asked?: Asked): Promise<boolean>;
  shape(): FrameShape;
  /**
   * Makes a vertical version of the play from the open one and opens it, or opens the one the play
   * has by now; the open one's file is not changed. Null when it was given up before a file was made.
   */
  createVertical(start: VerticalStart, asked?: Asked): Promise<VerticalVersion | null>;
  /**
   * Starts a new horizontal project of the play in place of the open one, as the first opening of
   * the play does: it has no file until it is edited. Rejects when the open one cannot be written,
   * false when it was given up.
   */
  startHorizontal(asked?: Asked): Promise<boolean>;
  /** Gives up what was asked and is not over: what comes now is meant for the version shown. */
  stay(): void;
  /** The play the versions are of, as the library lists it. */
  play(): { readonly title: string; readonly subtitle: string };
}

/** The project's file as the studio is given it: its state, its versions, and writing it at once (Ctrl+S). */
export type ProjectFile = SaveStatusHost & VersionFile & { save(): Promise<void> };
