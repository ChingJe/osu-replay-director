/**
 * The open version's file as the library has it, followed for the project host (`ProjectHost`):
 * the name a write gave it, a rename made elsewhere, and its deletion, found by a write or by a
 * listing of the library that no longer has it, or a write made elsewhere (another computer).
 * Either leaves what the studio holds in memory to be written as a new version.
 */

import { newProjectId, nextVersionName, versionNames } from '@ord/core';
import type { ProjectPlay, ProjectSummary } from '@ord/core';
import { call, onEvent } from '../../ipc.ts';
import {
  keepAsNewVersion,
  onBeforeFlush,
  onProjectFile,
  onWriteStatus,
  writeKeptShortly,
  writeKeptSoon,
  writeStatusOf,
} from '../../project/project-files.ts';
import type { LostWrites, ProjectFileEvent } from '../../project/project-files.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { showToast } from '../../ui/toast.ts';
import { becomeDraft } from './version-ops.ts';
import type { FileIdentity } from './version-ops.ts';

/** How long the library's projects stay unchanged before the open version's file is looked for, ms. */
const CHECK_QUIET_MS = 2000;

/** What following the file needs of the project host. */
export interface FileFollowHost {
  readonly play: ProjectPlay;
  readonly ident: FileIdentity;
  /** Whether a Save as is under way (`VersionOps.busy`). */
  busy(): boolean;
  /** The studio's state; null before the playback has loaded. */
  state(): StudioState | null;
  writeUnwritten(state: StudioState): void;
  /** Writes the project as it is now, whether or not a Save as is under way. */
  queueWrite(state: StudioState): void;
  changed(): void;
  /** The name a draft's first write gives it. */
  draftName(): string;
}

/** The files followed now, in the order they were opened, those of screens taken down whose last writes are not done included. */
const following = new Set<FileFollow>();
/** The finds of a deleted file whose edits a screen has taken to keep. */
const kept = new WeakSet<ProjectFileEvent>();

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
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly stopFlushing: () => void;
  private readonly stopFiles: () => void;
  private readonly stopListing: () => void;
  private stopWaiting: (() => void) | null = null;
  /** The name of the version found deleted after the screen was taken down, until its edits are written. */
  private lostName: string | null = null;
  /** The name of the version found written elsewhere, until the studio's edits are a version of their own. */
  private changedName: string | null = null;
  /**
   * The edits kept for a new version were made before its time line was made again, and later ones
   * came: they end up in the file that the later ones set aside.
   */
  private keptAside = false;

  constructor(host: FileFollowHost) {
    this.h = host;
    following.add(this);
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

  /**
   * The screen is taken down. The file is followed until what waits for it is written: a write
   * may still find it deleted, and the edits it carried are then written as a new version.
   */
  dispose(): void {
    if (this.stopWaiting !== null) return;
    clearTimeout(this.checkTimer);
    this.stopListing();
    this.stopWaiting = onWriteStatus(() => this.stopWhenWritten());
    this.keepOrphan();
    this.stopWhenWritten();
  }

  private stopWhenWritten(): void {
    if (this.stopWaiting === null) return;
    // The flush that found the file gone, or the next one, writes what is `orphaned`.
    if (this.orphaned && this.h.state() !== null) return;
    if (writeStatusOf(this.h.ident.id).unwritten) return;
    this.stopWaiting();
    this.stopFlushing();
    this.stopFiles();
    following.delete(this);
  }

  /** Whether a later screen has the project loaded: it was opened with what waits, and may have changed it since. */
  private isTakenOver(): boolean {
    const all = [...following];
    return all
      .slice(all.indexOf(this) + 1)
      .some(({ h }) => h.ident.id === this.h.ident.id && h.state() !== null);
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
      this.tellKept(event.meta.name);
      if (event.created) this.tellChanged(event.meta.name);
      const state = this.h.state();
      // A measure that came while the file was being made waits for it.
      if (state !== null && this.stopWaiting === null) this.h.writeUnwritten(state);
      // Only a new file takes the name it was made with: a replaced one keeps the name it has,
      // which a rename may have changed since this write was asked for.
      if (!event.created || event.meta.name === ident.name) return;
      ident.name = event.meta.name;
      this.h.changed();
      return;
    }
    // A measure that waited alone is dropped: the next edit finds the file changed again.
    if (event.kind === 'changed' && !event.edited) return;
    if (kept.has(event) || this.isTakenOver()) {
      this.forget();
      return;
    }
    if (event.edited && this.h.state() !== null) kept.add(event);
    if (event.kind === 'gone') this.markGone(event.id, event.edited, event.lost);
    else this.keepApart(event.lost);
  }

  /**
   * The version was written elsewhere while edits of the user's waited (`writes`): the file keeps
   * what was written there, and what the studio has is written at once as a new version, named as
   * Save as names one. Its undo history stays.
   */
  private keepApart(writes: LostWrites): void {
    const { name, unusable } = this.h.ident;
    this.forget(name === null ? null : nextVersionName(name, this.taken));
    this.changedName = name;
    if (unusable !== null && this.keepEarlier(writes, unusable, name, false)) return;
    this.orphaned = true;
    writeKeptShortly();
  }

  /** The studio's project was written as a new version by a Save as. */
  created(name: string): void {
    this.orphaned = false;
    this.tellChanged(name);
  }

  /**
   * The version was deleted elsewhere. What the studio has stays in memory as a draft, its next
   * change makes a version of its own (named as a draft's is). `lost`: an edit of the user's was
   * waiting to be written, so no file holds what the studio has: it is kept for a new version. A
   * version deleted with only a measure of its sound waiting stays deleted.
   */
  markGone(id: string, lost: boolean, writes: LostWrites = []): void {
    const { ident } = this.h;
    if (id !== ident.id) return;
    const { name, unusable } = ident;
    this.forget();
    if (unusable !== null && this.keepEarlier(writes, unusable, name, true)) return;
    this.orphaned = lost;
    if (this.stopWaiting === null) this.tellGone(lost);
    else if (lost) {
      this.lostName = name;
      writeKeptSoon();
    }
  }

  /**
   * Writes as a new version the edits in `writes` made before the time line was made again (see
   * `keepAsNewVersion`); false when there were none. `deleted`: the version `name` was deleted, not
   * written elsewhere.
   */
  private keepEarlier(
    writes: LostWrites,
    unusable: object,
    name: string | null,
    deleted: boolean,
  ): boolean {
    const id = newProjectId();
    const newName = name === null ? this.h.draftName() : nextVersionName(name, this.taken);
    // The kept writes are queued before the version is theirs: a screen taken down would stop following.
    this.orphaned = true;
    const { kept, rest } = keepAsNewVersion(writes, unusable, id, newName);
    if (!kept) return false;
    const { ident } = this.h;
    ident.id = id;
    ident.name = newName;
    ident.unusable = unusable;
    if (deleted) this.lostName = name;
    this.keptAside = rest;
    this.orphaned = rest;
    if (rest) writeKeptShortly();
    this.h.changed();
    return true;
  }

  /** The version is a draft from now on; `name` is what it will be called. */
  private forget(name: string | null = null): void {
    becomeDraft(this.h.ident);
    this.h.ident.name = name;
    void call('projects.list', {}).then(
      (listed) => {
        this.taken = versionNames(listed, this.h.play);
      },
      () => {},
    );
    this.h.changed();
  }

  private tellGone(lost: boolean): void {
    tell(
      lost
        ? 'This version was deleted. Your changes are kept, and saved as a new version when you edit again or leave.'
        : 'This version was deleted. Your next edit saves it as a new version.',
    );
  }

  private tellChanged(name: string): void {
    if (this.changedName === null) return;
    tell(
      `“${this.changedName}” was changed on another computer, so your changes are saved as a new version, “${name}”.${this.aside()}`,
    );
    this.changedName = null;
  }

  private tellKept(name: string): void {
    if (this.lostName === null) return;
    tell(
      `The version “${this.lostName}” was deleted. Your changes to it are saved as a new version, “${name}”.${this.aside()}`,
    );
    this.lostName = null;
  }

  private aside(): string {
    const said = this.keptAside
      ? ' Those made before its timeline was made again are kept beside it, with “.damaged” at the end of the file’s name.'
      : '';
    this.keptAside = false;
    return said;
  }

  /** Writes what the studio holds as a new version when no file holds it (see `orphaned`). */
  keepOrphan(): void {
    const state = this.h.state();
    if (this.orphaned && state !== null) this.h.queueWrite(state);
  }
}

function tell(message: string): void {
  // Too long for the top bar's slot, and worth being read to the end.
  showToast(message, 'warning', { inPage: true, durationMs: 8000 });
}
