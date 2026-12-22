/**
 * What the studio's header and dialogs know of the project's file, which the project host gives:
 * the save state's facts, and the operations on the play's versions.
 */

import type { ProjectSummary } from '@ord/core';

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

/** What the dialogs need of the project's file. */
export interface VersionFile extends Pick<SaveStatusHost, 'id' | 'name'> {
  /** The play's versions in the library now, the one saved last first. */
  versions(): Promise<ProjectSummary[]>;
  /** Saves the project as a new version called `name` and goes on in it; rejects when refused. */
  saveAs(name: string): Promise<void>;
  /** Gives the version the name `name`; rejects when refused. */
  rename(name: string): Promise<void>;
  /** Opens the version `id` in place of the open one; rejects when it cannot be, false when it was given up. */
  switchTo(id: string): Promise<boolean>;
  /** Gives up a switch that is not over: what is asked now is meant for the version shown. */
  stay(): void;
  /** The play the versions are of, as the library lists it. */
  play(): { readonly title: string; readonly subtitle: string };
}

/** The project's file as the studio is given it: its state, its versions, and writing it at once (Ctrl+S). */
export type ProjectFile = SaveStatusHost & VersionFile & { save(): Promise<void> };
