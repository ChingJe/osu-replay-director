/**
 * What a watched folder of styles is, at any moment: its versions, the one shown, what is wrong
 * with it, and what to do next to keep up with it. Nothing here touches the file system or asks
 * the time: the machine is told what was seen and when, and says what to do next, so that the
 * rules can be tested against any order in which things happen.
 *
 * The rules, which the model test checks after any order of events:
 *
 * - A version is the id of the draft kept for a usable folder. Numbers start at 1 and only rise;
 *   a version is made only when the folder's content differs from the newest version's; at most
 *   {@link MAX_VERSIONS} are listed, the oldest dropped first.
 * - What is shown is the newest version, until a person looks at another (`show`); a version
 *   that arrives then is shown at once. So after the folder has been quiet for long enough, what
 *   is shown is what the folder holds, unless a person chose to look at an older version.
 * - A folder that cannot be used changes no version: its problems are listed, and the newest
 *   usable version stays.
 * - A folder is read only after it stopped changing (two listings alike, half a second apart),
 *   and what was read counts only when the listing after the read is the one before it. It is
 *   read once more a few seconds after each change: a disk that keeps time in whole seconds
 *   cannot tell two saves in the same second apart.
 * - Putting a version back into the folder (`beginUse` … `wrote`) pauses all of this: what is in
 *   the folder then is read afresh, a folder with changes that are in no version is not written
 *   over unless the person says so, and what a failed or interrupted write leaves is read like
 *   any other change.
 * - An answer to something asked before the machine was paused, stopped or sent to put a version
 *   back is ignored (it carries the epoch it was asked in): the machine never acts on what was
 *   seen under other rules.
 */

import type { StyledType } from '@ord/core';

/** The times the machine works to, ms. */
export const LINK_TIMING = Object.freeze({
  /** Between two listings of a folder that is there. */
  pollMs: 500,
  /** Between two looks at a folder that is not there. */
  missingPollMs: 2000,
  /** After a read, until the folder is read once more. */
  rereadMs: 3000,
  /** How long a folder that cannot be read is waited for before it is listed as an error. */
  unreadableMs: 5000,
  /** Between two tries to keep a version that could not be kept. */
  keepRetryMs: 5000,
});

/** The versions listed. */
export const MAX_VERSIONS = 20;
/** The problems of the folder listed; the rest is counted. */
export const MAX_PROBLEM_LINES = 20;

/** What listing the folder's files showed. */
export type Listing =
  /** `print` says what the files are now (names, kinds, sizes and times): alike when nothing changed. */
  | { kind: 'found'; print: string }
  /** The folder is not there (or is no longer a plain folder). */
  | { kind: 'missing' }
  /** The files could not be listed (a lock, a permission). */
  | { kind: 'failed'; message: string };

/** What reading the folder gave. */
export type ReadOutcome =
  /** The folder holds a style that passed every check: its draft id, and its type. */
  | { kind: 'good'; id: string; type: StyledType }
  /** The folder has problems, a line each. */
  | { kind: 'problems'; lines: string[]; omitted: number }
  /** A file could not be read: it may be locked by whoever is writing it. */
  | { kind: 'unreadable'; message: string };

/** The outcome of keeping a version. */
export type KeepResult = { ok: true } | { ok: false; message: string };

/** What to do next. */
export type Task =
  /** Nothing to do before `until`. */
  | { kind: 'wait'; until: number }
  /** Nothing to do until something is asked (paused, stopped). */
  | { kind: 'halt' }
  | { kind: 'list'; epoch: number }
  /** Read the folder, which listed as `print`; `again` is the read that follows a change a few seconds later. */
  | { kind: 'read'; epoch: number; print: string; again: boolean }
  /** Keep the draft `id` (the one the last read found). */
  | { kind: 'keep'; epoch: number; id: string }
  /** Read the folder afresh, to see whether writing a version over it would lose anything. */
  | { kind: 'reread'; epoch: number }
  /** Write the version `number`, whose draft is `id`, into the folder. */
  | { kind: 'write'; epoch: number; number: number; id: string };

/** What the page is told of a link, except which link it is and its folder's name. */
export interface LinkSnapshot {
  revision: number;
  type: StyledType;
  versions: { number: number; styles: Record<string, string> }[];
  shown: number;
  families: Record<string, string[]>;
  problems: string[];
  omitted: number;
}

type Mode = 'watching' | 'paused' | 'using' | 'stopped';

/** What `beginUse` said. */
export type UseStart =
  | { kind: 'reread'; epoch: number }
  /** There is no such version listed, or the machine is not free to put one back (paused, stopped, or at it already). */
  | { kind: 'refused'; reason: 'no such version' | 'busy' };

/** What the fresh read before writing a version said. */
export type UseCheck =
  /** Write the version `number` (draft `id`). */
  | { kind: 'write'; epoch: number; number: number; id: string }
  /** The folder has changes that are in no version: ask first. */
  | { kind: 'unsaved' }
  /** The machine was stopped or paused meanwhile. */
  | { kind: 'gone' };

export class LinkModel {
  readonly type: StyledType;
  #revision = 0;
  #versions: { number: number; id: string }[] = [];
  #nextNumber = 1;
  #shown = 0;
  #families: string[] = [];
  #epoch = 0;
  #mode: Mode = 'watching';
  /** Not before this time is the next listing made. */
  #due = 0;
  /** The previous listing's print: what two listings in a row must agree on before a read. */
  #previous: string | null = null;
  /** The print the last applied read saw. */
  #seen: string | null = null;
  /** When the folder is read once more, ms; null when it is not. */
  #again: number | null = null;
  /** A read that two listings in a row asked for. */
  #toRead: { print: string; again: boolean } | null = null;
  #missingCount = 0;
  #gone = false;
  /** A file that could not be read, since when and why; it is listed as an error once it has stayed so for a while. */
  #unreadable: { since: number; message: string; listed: boolean } | null = null;
  #folderProblems: { lines: string[]; omitted: number } | null = null;
  /** The type of the style the folder holds, when it is not this link's. */
  #foreignType: StyledType | null = null;
  /** The id the last read found, which is not kept yet. */
  #pending: string | null = null;
  #keepFailure: string | null = null;
  #keepDue = 0;
  /** The version being put back, once the folder was read afresh and may be written. */
  #using: { number: number; id: string } | null = null;
  /** The version a person asked to put back, until it is written or given up. */
  #useTarget: { number: number; id: string } | null = null;

  /** A link whose first version is the draft `firstId`, kept already. */
  constructor(type: StyledType, firstId: string) {
    this.type = type;
    this.#versions.push({ number: this.#nextNumber++, id: firstId });
    this.#shown = 1;
    this.#families.push(firstId);
  }

  // -- reading ---------------------------------------------------------------------------------

  get mode(): Mode {
    return this.#mode;
  }

  /** The draft ids of the versions listed. */
  versionIds(): string[] {
    return this.#versions.map((version) => version.id);
  }

  /** The id of the version `number`; undefined when it is not listed. */
  idOf(number: number): string | undefined {
    return this.#versions.find((version) => version.number === number)?.id;
  }

  /** What is shown now: the number of the version and its id. */
  get shown(): { number: number; id: string } {
    const version = this.#versions.find((entry) => entry.number === this.#shown)!;
    return { ...version };
  }

  /** The newest version. */
  get latest(): { number: number; id: string } {
    return { ...this.#versions[this.#versions.length - 1]! };
  }

  /** The lines the page shows for what is wrong now: the notes of this feature first, then the folder's problems. */
  #lines(): { lines: string[]; omitted: number } {
    const lines: string[] = [];
    if (this.#gone) lines.push('The folder is not there any more.');
    if (this.#foreignType !== null) {
      lines.push(
        `The style changed from ${this.type} to ${this.#foreignType}; this folder is used by ${this.type} clips.`,
      );
    }
    if (this.#unreadable?.listed) lines.push(this.#unreadable.message);
    if (this.#keepFailure !== null) lines.push(this.#keepFailure);
    const problems = this.#folderProblems;
    return {
      lines: [...lines, ...(problems?.lines ?? [])],
      omitted: problems?.omitted ?? 0,
    };
  }

  snapshot(): LinkSnapshot {
    const { lines, omitted } = this.#lines();
    return {
      revision: this.#revision,
      type: this.type,
      versions: this.#versions.map((version) => ({
        number: version.number,
        styles: { '': version.id },
      })),
      shown: this.#shown,
      families: { '': [...this.#families] },
      problems: lines,
      omitted,
    };
  }

  /** Runs `change` and counts a revision when anything the page is told differs after it. */
  #commit<T>(change: () => T): T {
    const before = JSON.stringify({ ...this.snapshot(), revision: 0 });
    const result = change();
    if (JSON.stringify({ ...this.snapshot(), revision: 0 }) !== before) this.#revision += 1;
    return result;
  }

  // -- what to do next -------------------------------------------------------------------------

  /** What to do at `now`. The same answer is given until something is applied. */
  task(now: number): Task {
    if (this.#mode === 'paused' || this.#mode === 'stopped') return { kind: 'halt' };
    if (this.#mode === 'using') {
      // A write is asked for by `checked`; before that, the read it asks for.
      return this.#using === null
        ? { kind: 'reread', epoch: this.#epoch }
        : { kind: 'write', epoch: this.#epoch, ...this.#using };
    }
    if (this.#pending !== null && now >= this.#keepDue) {
      return { kind: 'keep', epoch: this.#epoch, id: this.#pending };
    }
    const next = this.#pending !== null ? Math.min(this.#due, this.#keepDue) : this.#due;
    if (this.#toRead !== null) {
      return { kind: 'read', epoch: this.#epoch, ...this.#toRead };
    }
    if (now < this.#due) {
      return { kind: 'wait', until: next };
    }
    return { kind: 'list', epoch: this.#epoch };
  }

  // -- what was seen ---------------------------------------------------------------------------

  /** A listing of the folder, asked for by a `list` task. */
  listed(epoch: number, now: number, listing: Listing): void {
    if (epoch !== this.#epoch || this.#mode !== 'watching') return;
    this.#commit(() => this.#applyListing(now, listing));
  }

  #applyListing(now: number, listing: Listing): void {
    if (listing.kind === 'missing') {
      this.#missingCount += 1;
      this.#previous = null;
      this.#toRead = null;
      this.#due = now + LINK_TIMING.missingPollMs;
      // Twice in a row: a folder that is being renamed or rewritten is gone for a moment.
      if (this.#missingCount >= 2) this.#gone = true;
      return;
    }
    this.#missingCount = 0;
    this.#gone = false;
    if (listing.kind === 'failed') {
      this.#noteUnreadable(now, listing.message);
      this.#previous = null;
      this.#due = now + LINK_TIMING.pollMs;
      return;
    }
    this.#due = now + LINK_TIMING.pollMs;
    if (listing.print !== this.#previous) {
      // Still changing, or the first look: not yet.
      this.#previous = listing.print;
      return;
    }
    if (listing.print !== this.#seen) {
      this.#toRead = { print: listing.print, again: false };
    } else if (this.#again !== null && now >= this.#again) {
      this.#toRead = { print: listing.print, again: true };
    }
  }

  #noteUnreadable(now: number, message: string): void {
    this.#unreadable ??= { since: now, message, listed: false };
    this.#unreadable.message = message;
    this.#unreadable.listed = now - this.#unreadable.since >= LINK_TIMING.unreadableMs;
  }

  /**
   * A read of the folder, asked for by a `read` task: `before` is the print it was asked for and
   * `after` the listing made when the read ended; a read counts only when they agree.
   */
  readDone(
    epoch: number,
    now: number,
    again: boolean,
    outcome: ReadOutcome,
    before: string,
    after: Listing,
  ): void {
    if (epoch !== this.#epoch || this.#mode !== 'watching') return;
    this.#commit(() => {
      this.#toRead = null;
      if (outcome.kind === 'unreadable') {
        this.#noteUnreadable(now, outcome.message);
        // Taken as still changing: it is listed and read again, until it is an error.
        this.#previous = null;
        this.#due = now + LINK_TIMING.pollMs;
        return;
      }
      if (after.kind !== 'found' || after.print !== before) {
        // It changed while it was read: what was read is not what is there.
        this.#applyListing(now, after);
        return;
      }
      this.#unreadable = null;
      this.#seen = before;
      this.#previous = before;
      this.#again = again ? null : now + LINK_TIMING.rereadMs;
      this.#due = now + LINK_TIMING.pollMs;
      this.#applyOutcome(outcome);
    });
  }

  #applyOutcome(outcome: Exclude<ReadOutcome, { kind: 'unreadable' }>): void {
    if (outcome.kind === 'problems') {
      this.#folderProblems = { lines: outcome.lines, omitted: outcome.omitted };
      // What was read before and is not kept yet is not what the folder holds any more.
      this.#pending = null;
      this.#keepFailure = null;
      return;
    }
    this.#folderProblems = null;
    if (outcome.type !== this.type) {
      this.#foreignType = outcome.type;
      this.#pending = null;
      this.#keepFailure = null;
      return;
    }
    this.#foreignType = null;
    if (outcome.id === this.latest.id) {
      // Nothing new (the folder is as it was, or went back to it): no version, no failure to keep.
      this.#pending = null;
      this.#keepFailure = null;
      return;
    }
    if (this.#pending !== outcome.id) {
      this.#pending = outcome.id;
      this.#keepFailure = null;
      this.#keepDue = 0;
    }
  }

  /** The outcome of a `keep` task. */
  kept(epoch: number, now: number, id: string, result: KeepResult): void {
    if (epoch !== this.#epoch || this.#mode !== 'watching' || this.#pending !== id) return;
    this.#commit(() => {
      if (!result.ok) {
        this.#keepFailure = result.message;
        this.#keepDue = now + LINK_TIMING.keepRetryMs;
        return;
      }
      this.#pending = null;
      this.#keepFailure = null;
      this.#addVersion(id);
    });
  }

  /** A new version: it is shown. */
  #addVersion(id: string): void {
    const number = this.#nextNumber++;
    this.#versions.push({ number, id });
    if (this.#versions.length > MAX_VERSIONS) this.#versions.shift();
    if (!this.#families.includes(id)) this.#families.push(id);
    this.#shown = number;
  }

  // -- what a person asks ----------------------------------------------------------------------

  /** Shows the version `number`; false when there is none of that number. */
  show(number: number): boolean {
    if (!this.#versions.some((version) => version.number === number)) return false;
    this.#commit(() => {
      this.#shown = number;
    });
    return true;
  }

  /** Starts putting the version `number` back: from here the machine only reads and writes for it. */
  beginUse(number: number): UseStart {
    const version = this.#versions.find((entry) => entry.number === number);
    if (version === undefined) return { kind: 'refused', reason: 'no such version' };
    if (this.#mode !== 'watching') return { kind: 'refused', reason: 'busy' };
    this.#commit(() => {
      this.#epoch += 1;
      this.#mode = 'using';
      this.#using = null;
      this.#useTarget = { ...version };
      this.#toRead = null;
      this.#pending = null;
      this.#keepFailure = null;
    });
    return { kind: 'reread', epoch: this.#epoch };
  }

  /**
   * The folder, read afresh for `beginUse`. Writing goes on when the folder holds a version (it
   * loses nothing) or `replace` says to lose what it holds.
   */
  checked(epoch: number, now: number, outcome: ReadOutcome, replace: boolean): UseCheck {
    if (epoch !== this.#epoch || this.#mode !== 'using' || this.#useTarget === null) {
      return { kind: 'gone' };
    }
    const holdsAVersion = outcome.kind === 'good' && this.versionIds().includes(outcome.id);
    if (!holdsAVersion && !replace) {
      this.#resume(now);
      return { kind: 'unsaved' };
    }
    this.#using = { ...this.#useTarget };
    return { kind: 'write', epoch, ...this.#using };
  }

  /** The folder could not be read for `checked`: the same as a folder with changes that are in no version. */
  checkFailed(epoch: number, now: number, replace: boolean): UseCheck {
    return this.checked(epoch, now, { kind: 'unreadable', message: '' }, replace);
  }

  /**
   * The outcome of writing the version back. When it was written, it is the newest version (a
   * copy of its content, unless it is the newest already) and is shown; whatever the outcome, the
   * folder is read again afterwards, and a write that failed leaves the versions as they were.
   */
  wrote(epoch: number, now: number, ok: boolean): boolean {
    if (epoch !== this.#epoch || this.#mode !== 'using' || this.#using === null) return false;
    const target = this.#using;
    this.#commit(() => {
      if (ok) {
        if (target.id !== this.latest.id) this.#addVersion(target.id);
        else this.#shown = this.latest.number;
        // The errors the folder had are gone with what caused them.
        this.#folderProblems = null;
        this.#foreignType = null;
        this.#unreadable = null;
        this.#keepFailure = null;
      }
      this.#resume(now);
    });
    return true;
  }

  /** The folder was written (or not) by a version put back: it is read once more, whatever it holds. */
  #resume(now: number): void {
    this.#epoch += 1;
    this.#mode = 'watching';
    this.#using = null;
    this.#useTarget = null;
    this.#previous = null;
    this.#seen = null;
    this.#again = null;
    this.#due = now;
  }

  // -- life ------------------------------------------------------------------------------------

  /** Stops looking (another project is open): what was asked is forgotten. */
  pause(): void {
    if (this.#mode === 'stopped') return;
    this.#commit(() => {
      this.#epoch += 1;
      this.#mode = 'paused';
      this.#toRead = null;
      this.#pending = null;
      this.#keepFailure = null;
      this.#using = null;
      this.#useTarget = null;
    });
  }

  /** Looks again: the folder is read afresh, which makes a version only when it differs from the newest. */
  resume(now: number): void {
    if (this.#mode !== 'paused') return;
    this.#commit(() => this.#resume(now));
  }

  stop(): void {
    this.#epoch += 1;
    this.#mode = 'stopped';
  }
}
