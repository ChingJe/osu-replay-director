/**
 * The open version's file as the library has it, followed for the project host (`ProjectHost`):
 * the name a write gave it, a rename made elsewhere, and its deletion, found by a write or by a
 * listing of the library that no longer has it. A deleted version leaves what the studio holds in
 * memory as a draft, written as a new version later.
 */

import { versionNames } from '@ord/core';
import type { ProjectPlay, ProjectSummary } from '@ord/core';
import { call, onEvent } from '../../ipc.ts';
import { onBeforeFlush, onProjectFile, writeStatusOf } from '../../project/project-files.ts';
import type { ProjectFileEvent } from '../../project/project-files.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { showToast } from '../../ui/toast.ts';
import type { FileIdentity } from './version-ops.ts';

/** How long the library's projects stay unchanged before the open version's file is looked for, ms. */
const CHECK_QUIET_MS = 2000;

/** What following the file needs of the project host. */
export interface FileFollowHost {
  readonly play: ProjectPlay;
  readonly ident: FileIdentity;
  /** Whether a file operation is under way (`VersionOps.busy`). */
  busy(): boolean;
  /** The studio's state; null before the playback has loaded. */
  state(): StudioState | null;
  /** Writes the project, a moment from now (`keepTime`: it is no edit). */
  write(state: StudioState, keepTime: boolean): void;
  /** Writes the project as it is now, whether or not a file operation is under way. */
  queueWrite(state: StudioState): void;
  changed(): void;
}

export class FileFollow {
  private readonly h: FileFollowHost;
  /** The names the play's other versions have (read at opening, to choose a free name). */
  taken: string[] = [];
  /**
   * The file was found deleted by a write that carried an edit of the user's: that edit is in no
   * file. What the studio holds is written as a new version when the page writes what it holds
   * (leaving, closing) or a version is opened, or by the next change. A write with only a measure
   * of the loudness does not set it: the version stays deleted.
   */
  orphaned = false;
  /** The version whose first write was made before a measure of the loudness arrived. */
  measureWaitsFor: string | null = null;
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly stopFlushing: () => void;
  private readonly stopFiles: () => void;
  private readonly stopListing: () => void;

  constructor(host: FileFollowHost) {
    this.h = host;
    this.stopFiles = onProjectFile((event) => this.fileEvent(event));
    this.stopFlushing = onBeforeFlush(() => {
      if (!this.h.busy()) this.keepOrphan();
    });
    // The library's projects changed (maybe this version was deleted, from the Projects tab of
    // another window or by hand): the version is looked for when nothing of it waits to be written.
    this.stopListing = onEvent(
      typeof window === 'undefined' ? undefined : window.ord,
      'projects.changed',
      () => this.scheduleCheck(),
    );
  }

  /** Stops following the file (the screen is taken down), writing first what only memory holds. */
  dispose(): void {
    // The page writes what it holds after this; what is only in memory goes with it.
    if (!this.h.busy()) this.keepOrphan();
    clearTimeout(this.checkTimer);
    this.stopFlushing();
    this.stopFiles();
    this.stopListing();
  }

  /**
   * The library's projects changed. Every write of this page's own says so too, so the version is
   * looked for once things have been quiet for a moment, not after every autosave.
   */
  private scheduleCheck(): void {
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => void this.checkFile(), CHECK_QUIET_MS);
  }

  /** Whether the version's file is still in the library; when it is not, the version is a draft. */
  private async checkFile(): Promise<void> {
    const { ident } = this.h;
    const id = ident.id;
    if (id === null || !ident.hasFile) return;
    const known = (): boolean =>
      !writeStatusOf(id).unwritten &&
      (writeStatusOf(id).savedAt !== null || ident.storedAt !== null);
    if (!known()) return;
    let listed: ProjectSummary[];
    try {
      listed = await call('projects.list', {});
    } catch {
      return;
    }
    // Another operation may have gone on meanwhile (this version was left, or is being written).
    if (ident.id !== id || this.h.busy() || !known()) return;
    if (!listed.some((entry) => entry.id === id)) this.markGone(id, false);
    else this.seeListing(listed);
  }

  /**
   * Takes what a listing of the library says: the names the play's versions have, and the name
   * this version has when it was renamed elsewhere (not while a change of it waits to be written:
   * the file may be about to change).
   */
  seeListing(listed: readonly ProjectSummary[]): void {
    this.taken = versionNames(listed, this.h.play);
    const { ident } = this.h;
    const { id } = ident;
    const name = listed.find((entry) => entry.id === id)?.meta?.name;
    if (name === undefined || name === ident.name || writeStatusOf(id!).unwritten) return;
    ident.name = name;
    this.h.changed();
  }

  /** What happened to the file of a version: the name it got, or the file gone. */
  private fileEvent(event: ProjectFileEvent): void {
    const { ident } = this.h;
    if (event.id !== ident.id) return;
    if (event.kind === 'written') {
      // The file is there now (a write only queued does not make one that can be renamed).
      ident.hasFile = true;
      if (event.setAside === ident.unusable) ident.unusable = null;
      const state = this.h.state();
      if (this.measureWaitsFor === event.id && state !== null && ident.unusable === null) {
        this.measureWaitsFor = null;
        this.h.write(state, true);
      }
      // Only a new file takes the name it was made with: a replaced one keeps the name it has,
      // which a rename may have changed since this write was asked for.
      if (!event.created || event.meta.name === ident.name) return;
      ident.name = event.meta.name;
      this.h.changed();
      return;
    }
    this.markGone(event.id, event.edited);
  }

  /**
   * The version was deleted elsewhere. What the studio has stays in memory as a draft, its next
   * change makes a version of its own (named as a draft's is). `lost`: an edit of the user's was
   * waiting to be written, so no file holds what the studio has: it is kept for a new version. A
   * version deleted with only a measure of its sound waiting stays deleted.
   */
  markGone(id: string, lost: boolean): void {
    const { ident } = this.h;
    if (id !== ident.id) return;
    ident.id = null;
    ident.hasFile = false;
    ident.unusable = null;
    ident.name = null;
    ident.createdAt = null;
    ident.storedAt = null;
    this.measureWaitsFor = null;
    this.orphaned = lost;
    void call('projects.list', {}).then(
      (listed) => {
        this.taken = versionNames(listed, this.h.play);
      },
      () => {},
    );
    showToast(
      lost
        ? 'This version was deleted. Your changes are kept, and saved as a new version when you edit again or leave.'
        : 'This version was deleted. Your next edit saves it as a new version.',
      'warning',
      // Too long for the top bar's slot, and worth being read to the end.
      { inPage: true, durationMs: 8000 },
    );
    this.h.changed();
  }

  /** Writes what the studio holds as a new version when no file holds it (see `orphaned`). */
  keepOrphan(): void {
    const state = this.h.state();
    if (this.orphaned && state !== null) this.h.queueWrite(state);
  }
}
