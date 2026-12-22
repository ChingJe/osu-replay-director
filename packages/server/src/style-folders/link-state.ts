/**
 * What a watched folder of styles is, at any moment: its versions, the one shown, what is wrong
 * with it, and what to do next to keep up with it. Nothing here touches the file system or asks
 * the time: the machine is told what was seen and when, and says what to do next, so that the
 * rules can be tested against any order in which things happen.
 *
 * The rules, which the model test checks after any order of events:
 *
 * - A version is the id of the draft kept for a usable folder (for a whole look, an id made of
 *   the drafts of its places and the hash of its `layout.json`: it is the same when, and only
 *   when, none of those changed). Numbers start at 1 and only rise;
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
import { frameOfLayout } from '@ord/core/style-folders';
import type { AppliedLook } from './applied-store.ts';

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
  /** Between two tries to keep a version that could not be kept: the first wait; it doubles up to {@link keepRetryMaxMs}. */
  keepRetryMs: 5000,
  keepRetryMaxMs: 60_000,
  /** How long a content must stand unchanged before what is wrong with it is told. */
  problemsAfterMs: 2000,
  /** Between two tries to read the folder afresh before a version is put back, when it cannot be read. */
  rereadRetryMs: 400,
});

/** How many times the fresh read before a put-back is tried again when the folder cannot be read. */
const REREAD_TRIES = 4;

/** The versions listed. */
export const MAX_VERSIONS = 20;
/** The versions kept that a change of shape replaced in the project. */
export const MAX_RESHAPED = 8;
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

/** The `layout.json` of a look as written: its SHA-256 and its text. */
export interface LookLayout {
  sha256: string;
  text: string;
}

/** What a version holds besides its id: the draft id of each place, and for a look its `layout.json`. */
export interface VersionContent {
  styles: Record<string, string>;
  layout: LookLayout | null;
}

/** What reading the folder gave. */
export type ReadOutcome =
  /**
   * The folder holds a style that passed every check: its draft id, and its type. A look has no
   * type; its `id` stands for all of its places, which `styles` names (by place) with the
   * `layout` it came with.
   */
  | {
      kind: 'good';
      id: string;
      type: StyledType | null;
      styles?: Record<string, string>;
      layout?: LookLayout;
    }
  /** The folder has problems, a line each. */
  | { kind: 'problems'; lines: string[]; omitted: number }
  /** A file could not be read: it may be locked by whoever is writing it. */
  | { kind: 'unreadable'; message: string };

/** The outcome of keeping a version. */
export type KeepResult =
  | { ok: true }
  /** `permanent`: the same content will fail again, so it is not tried again until the content changes. */
  | { ok: false; message: string; permanent?: boolean };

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
  kind: 'style' | 'look';
  type: StyledType | null;
  versions: { number: number; styles: Record<string, string>; layout?: string }[];
  shown: number;
  families: Record<string, string[]>;
  problems: string[];
  omitted: number;
  shownLayout: string | null;
  applied: AppliedLook | null;
}

/** A version listed. */
interface Version extends VersionContent {
  number: number;
  id: string;
}

type Mode = 'watching' | 'paused' | 'using' | 'stopped';

/** A failure of listing or reading that is told only once it has lasted. */
interface Failure {
  since: number;
  message: string;
  listed: boolean;
}

function noted(previous: Failure | null, now: number, message: string): Failure {
  const since = previous?.since ?? now;
  return { since, message, listed: now - since >= LINK_TIMING.unreadableMs };
}

/** What `beginUse` and `beginSave` said. */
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
  /** The folder could not be read afresh, and the person had said to replace it: nothing is written. */
  | { kind: 'failed'; message: string }
  /** The folder could not be read afresh; the read is tried again after a moment. */
  | { kind: 'again' }
  /** The machine was stopped or paused meanwhile. */
  | { kind: 'gone' };

export class LinkModel {
  readonly type: StyledType | null;
  readonly kind: 'style' | 'look';
  #revision = 0;
  #versions: Version[] = [];
  #nextNumber = 1;
  #shown = 0;
  /** Every draft id the link made, by place. */
  #families: Record<string, string[]> = {};
  /** The version of a look the page applied last. */
  #applied: AppliedLook | null = null;
  /** The versions a change of shape replaced, the oldest first, which an undo in the page can apply again. */
  readonly #before = new Map<string, AppliedLook>();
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
  /** The listing that failed, since when and why; it is listed as an error once it has stayed so for a while. */
  #listFailure: { since: number; message: string; listed: boolean } | null = null;
  /** A file that could not be read: the same, for a read. */
  #readFailure: { since: number; message: string; listed: boolean } | null = null;
  #folderProblems: { lines: string[]; omitted: number } | null = null;
  /** When the listing last showed something other than before: how long a content has stood unchanged. */
  #printSince = 0;
  /** The problems of the content read last, until it has stood unchanged long enough to be told. */
  #hidden: { lines: string[]; omitted: number; at: number } | null = null;
  /** The type of the style the folder holds, when it is not this link's. */
  #foreignType: StyledType | null = null;
  /** The id the last read found, which is not kept yet, and what it holds. */
  #pending: string | null = null;
  #pendingContent: VersionContent | null = null;
  #keepFailure: string | null = null;
  #keepDue = 0;
  /** How many tries to keep the pending version failed. */
  #keepTries = 0;
  /** When, and how often, the fresh read before a put-back is tried. */
  #useDue = 0;
  #useTries = 0;
  /** The version being put back, once the folder was read afresh and may be written. */
  #using: { number: number; id: string } | null = null;
  /** The version a person asked to put back (or to make), until it is written or given up. */
  #useTarget: { number: number; id: string; content: VersionContent } | null = null;

  /**
   * A link whose first version is the draft `firstId`, kept already. A look (`first` given, with
   * its `layout`) has no type, and its first version holds the drafts of its places.
   */
  constructor(type: StyledType | null, firstId: string, first?: VersionContent) {
    this.type = type;
    this.kind = first?.layout == null ? 'style' : 'look';
    this.#addVersion(firstId, first ?? { styles: { '': firstId }, layout: null });
  }

  // -- reading ---------------------------------------------------------------------------------

  /** Whether `epoch` is the one of the put-back that is under way: false once it was paused, stopped or ended. */
  usingEpoch(epoch: number): boolean {
    return epoch === this.#epoch && this.#mode === 'using';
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
    const { number, id } = this.#versions.find((entry) => entry.number === this.#shown)!;
    return { number, id };
  }

  /** The content of the version shown. */
  get shownContent(): VersionContent {
    const { styles, layout } = this.#versions.find((entry) => entry.number === this.#shown)!;
    return { styles: { ...styles }, layout };
  }

  /** The newest version. */
  get latest(): { number: number; id: string } {
    const { number, id } = this.#versions[this.#versions.length - 1]!;
    return { number, id };
  }

  /** What the newest version holds (the page's own copies of it are not changed by this). */
  get latestContent(): VersionContent {
    const { styles, layout } = this.#versions[this.#versions.length - 1]!;
    return { styles: { ...styles }, layout };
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
    if (this.#listFailure?.listed) lines.push(this.#listFailure.message);
    if (this.#readFailure?.listed) lines.push(this.#readFailure.message);
    if (this.#keepFailure !== null) lines.push(this.#keepFailure);
    const problems = this.#folderProblems;
    return {
      lines: [...lines, ...(problems?.lines ?? [])],
      omitted: problems?.omitted ?? 0,
    };
  }

  snapshot(): LinkSnapshot {
    const { lines, omitted } = this.#lines();
    const shown = this.#versions.find((entry) => entry.number === this.#shown)!;
    return {
      revision: this.#revision,
      kind: this.kind,
      type: this.type,
      versions: this.#versions.map((version) => ({
        number: version.number,
        styles: { ...version.styles },
        ...(version.layout === null ? {} : { layout: version.layout.sha256 }),
      })),
      shown: this.#shown,
      families: Object.fromEntries(
        Object.entries(this.#families).map(([place, ids]) => [place, [...ids]]),
      ),
      problems: lines,
      omitted,
      shownLayout: shown.layout?.text ?? null,
      applied:
        this.#applied === null
          ? null
          : {
              ...this.#applied,
              styles: { ...this.#applied.styles },
              given: [...this.#applied.given],
            },
    };
  }

  /** What the page is told, without the text of any `layout.json` (their hashes stand for them), as a text to compare. */
  #told(): string {
    const { shownLayout, applied, ...rest } = this.snapshot();
    const shown = this.#versions.find((entry) => entry.number === this.#shown)!;
    return JSON.stringify({
      ...rest,
      revision: 0,
      shownLayout: shown.layout?.sha256 ?? shownLayout,
      applied: applied === null ? null : { number: applied.number, sha256: applied.sha256 },
    });
  }

  /** Runs `change` and counts a revision when anything the page is told differs after it. */
  #commit<T>(change: () => T): T {
    const before = this.#told();
    const result = change();
    if (this.#told() !== before) this.#revision += 1;
    return result;
  }

  // -- what to do next -------------------------------------------------------------------------

  /** What to do at `now`. The same answer is given until something is applied. */
  task(now: number): Task {
    if (this.#mode === 'paused' || this.#mode === 'stopped') return { kind: 'halt' };
    if (this.#mode === 'using') {
      // A write is asked for by `checked`; before that, the read it asks for.
      if (this.#using !== null) return { kind: 'write', epoch: this.#epoch, ...this.#using };
      return now < this.#useDue
        ? { kind: 'wait', until: this.#useDue }
        : { kind: 'reread', epoch: this.#epoch };
    }
    if (this.#hidden !== null && now >= this.#hidden.at) {
      const { lines, omitted } = this.#hidden;
      this.#commit(() => {
        this.#folderProblems = { lines, omitted };
        this.#hidden = null;
      });
    }
    if (this.#pending !== null && now >= this.#keepDue) {
      return { kind: 'keep', epoch: this.#epoch, id: this.#pending };
    }
    let next = this.#pending !== null ? Math.min(this.#due, this.#keepDue) : this.#due;
    if (this.#hidden !== null) next = Math.min(next, this.#hidden.at);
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
      this.#listFailure = noted(this.#listFailure, now, listing.message);
      this.#previous = null;
      this.#due = now + LINK_TIMING.pollMs;
      return;
    }
    // A listing that works again is no error any more, whether or not the files changed.
    this.#listFailure = null;
    this.#due = now + LINK_TIMING.pollMs;
    if (listing.print !== this.#previous) {
      // Still changing, or the first look: not yet.
      this.#previous = listing.print;
      this.#printSince = now;
      this.#hidden = null;
      return;
    }
    if (listing.print !== this.#seen) {
      this.#toRead = { print: listing.print, again: false };
    } else if (this.#again !== null && now >= this.#again) {
      this.#toRead = { print: listing.print, again: true };
    }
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
        this.#readFailure = noted(this.#readFailure, now, outcome.message);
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
      this.#readFailure = null;
      this.#seen = before;
      this.#previous = before;
      this.#again = again ? null : now + LINK_TIMING.rereadMs;
      this.#due = now + LINK_TIMING.pollMs;
      this.#applyOutcome(now, outcome);
    });
  }

  #applyOutcome(now: number, outcome: Exclude<ReadOutcome, { kind: 'unreadable' }>): void {
    if (outcome.kind === 'problems') {
      // What is wrong is told once the content has stood unchanged for a moment: a picture saved
      // a second before the `style.json` that names it is no error.
      const { lines, omitted } = outcome;
      const at = this.#printSince + LINK_TIMING.problemsAfterMs;
      if (now >= at) {
        this.#folderProblems = { lines, omitted };
        this.#hidden = null;
      } else {
        this.#hidden = { lines, omitted, at };
      }
      // What was read before and is not kept yet is not what the folder holds any more.
      this.#pending = null;
      this.#keepFailure = null;
      return;
    }
    this.#hidden = null;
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
      this.#pendingContent = {
        styles: outcome.styles ?? { '': outcome.id },
        layout: outcome.layout ?? null,
      };
      this.#keepFailure = null;
      this.#keepDue = 0;
      this.#keepTries = 0;
    }
  }

  /** The outcome of a `keep` task. */
  kept(epoch: number, now: number, id: string, result: KeepResult): void {
    if (epoch !== this.#epoch || this.#mode !== 'watching' || this.#pending !== id) return;
    this.#commit(() => {
      if (!result.ok) {
        this.#keepFailure = result.message;
        // What cannot get better is not tried again until the content changes; what may (a full
        // disk, a lock) is tried again after a wait that grows.
        this.#keepDue = result.permanent
          ? Number.POSITIVE_INFINITY
          : now +
            Math.min(LINK_TIMING.keepRetryMaxMs, LINK_TIMING.keepRetryMs * 2 ** this.#keepTries);
        this.#keepTries += 1;
        return;
      }
      const content = this.#pendingContent!;
      this.#pending = null;
      this.#pendingContent = null;
      this.#keepFailure = null;
      this.#keepTries = 0;
      this.#addVersion(id, content);
    });
  }

  /** A new version: it is shown. */
  #addVersion(id: string, content: VersionContent): void {
    const number = this.#nextNumber++;
    this.#versions.push({
      number,
      id,
      styles: { ...content.styles },
      layout: content.layout === null ? null : { ...content.layout },
    });
    if (this.#versions.length > MAX_VERSIONS) this.#versions.shift();
    for (const [place, draft] of Object.entries(content.styles)) {
      const family = this.#families[place] ?? [];
      this.#families[place] = family;
      if (!family.includes(draft)) family.push(draft);
    }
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
    return this.#beginWrite({
      number,
      id: version.id,
      content: { styles: { ...version.styles }, layout: version.layout },
    });
  }

  /**
   * Starts writing a version that is not listed yet, `id` with the `content` it will hold (a look
   * whose `layout.json` is written over): the same as {@link beginUse} from there on, and it is
   * the newest version when it was written.
   */
  beginSave(id: string, content: VersionContent): UseStart {
    return this.#beginWrite({ number: this.#nextNumber, id, content });
  }

  #beginWrite(target: { number: number; id: string; content: VersionContent }): UseStart {
    if (this.#mode !== 'watching') return { kind: 'refused', reason: 'busy' };
    this.#commit(() => {
      this.#epoch += 1;
      this.#mode = 'using';
      this.#using = null;
      this.#useTarget = target;
      this.#useTries = 0;
      this.#useDue = 0;
      this.#toRead = null;
      this.#hidden = null;
      this.#pending = null;
      this.#pendingContent = null;
      this.#keepFailure = null;
    });
    return { kind: 'reread', epoch: this.#epoch };
  }

  /**
   * The folder, read afresh for `beginUse`. Writing goes on when the folder holds a version (it
   * loses nothing) or `replace` says to lose what it holds. A folder that cannot be read is read
   * again a few times (whoever saves it may hold it for a moment) before the person is asked.
   */
  checked(epoch: number, now: number, outcome: ReadOutcome, replace: boolean): UseCheck {
    if (epoch !== this.#epoch || this.#mode !== 'using' || this.#useTarget === null) {
      return { kind: 'gone' };
    }
    if (outcome.kind === 'unreadable') {
      this.#useTries += 1;
      if (this.#useTries < REREAD_TRIES) {
        this.#useDue = now + LINK_TIMING.rereadRetryMs;
        return { kind: 'again' };
      }
      // Still not readable: what it holds is not known, so nothing may be written over it.
      this.#commit(() => this.#resume(now));
      return replace
        ? { kind: 'failed', message: `${outcome.message} Nothing was written.` }
        : { kind: 'unsaved' };
    }
    const holdsAVersion = outcome.kind === 'good' && this.versionIds().includes(outcome.id);
    if (!holdsAVersion && !replace) {
      this.#commit(() => this.#resume(now));
      return { kind: 'unsaved' };
    }
    this.#using = { number: this.#useTarget.number, id: this.#useTarget.id };
    return { kind: 'write', epoch, ...this.#using };
  }

  /**
   * The outcome of writing the version back. When it was written, it is the newest version (a
   * copy of its content, unless it is the newest already) and is shown; whatever the outcome, the
   * folder is read again afterwards, and a write that failed leaves the versions as they were.
   */
  wrote(epoch: number, now: number, ok: boolean): boolean {
    if (epoch !== this.#epoch || this.#mode !== 'using' || this.#using === null) return false;
    const target = this.#useTarget!;
    this.#commit(() => {
      if (ok) {
        if (target.id !== this.latest.id) this.#addVersion(target.id, target.content);
        else this.#shown = this.latest.number;
        // The errors the folder had are gone with what caused them.
        this.#folderProblems = null;
        this.#hidden = null;
        this.#foreignType = null;
        this.#readFailure = null;
        this.#listFailure = null;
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
    this.#hidden = null;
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
      this.#hidden = null;
      this.#pending = null;
      this.#pendingContent = null;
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

  // -- what the page applied -------------------------------------------------------------------

  /**
   * The page applied the version `number` of a look: it is what later versions are merged
   * against, and is kept (with its `layout.json`) whether or not it is listed later. With
   * `sha256` (of that file) it can be one that a change of shape replaced, listed or not. Null when
   * there is no such version or the link is one of a style.
   */
  markApplied(number: number, given: readonly string[], sha256?: string): AppliedLook | null {
    const listed = this.#versions.find((entry) => entry.number === number);
    const version =
      listed?.layout != null && (sha256 ?? listed.layout.sha256) === listed.layout.sha256
        ? { ...listed.layout, layout: listed.layout.text, styles: listed.styles }
        : this.#before.get(`${number} ${sha256}`);
    if (version === undefined) return null;
    const applied: AppliedLook = {
      number,
      sha256: version.sha256,
      layout: version.layout,
      styles: { ...version.styles },
      // The places given only grow: a call that is late or short cannot take one back.
      given: [...new Set([...(this.#applied?.given ?? []), ...given])],
    };
    const had = this.#applied;
    // Taken out, so that going back and forth over the kept versions drops none of them.
    this.#before.delete(`${number} ${applied.sha256}`);
    if (had !== null && frameOfLayout(had.layout) !== frameOfLayout(applied.layout)) {
      this.#before.set(`${had.number} ${had.sha256}`, had);
      if (this.#before.size > MAX_RESHAPED) this.#before.delete([...this.#before.keys()][0]!);
    }
    this.#commit(() => {
      this.#applied = applied;
    });
    return { ...applied, styles: { ...applied.styles }, given: [...applied.given] };
  }

  /**
   * What a record kept says was applied, for a link made again (a look only). The drafts of that
   * version belong to the link's family, so that clips drawn in them by an earlier run are
   * followed.
   */
  restoreApplied(applied: AppliedLook): void {
    if (this.kind !== 'look') return;
    this.#commit(() => {
      this.#applied = { ...applied, styles: { ...applied.styles }, given: [...applied.given] };
      for (const [place, draft] of Object.entries(applied.styles)) {
        const family = this.#families[place] ?? [];
        this.#families[place] = family;
        if (!family.includes(draft)) family.unshift(draft);
      }
    });
  }

  /** The draft ids of the places of the version `number`; undefined when it is not listed. */
  stylesOf(number: number): Record<string, string> | undefined {
    const version = this.#versions.find((entry) => entry.number === number);
    return version === undefined ? undefined : { ...version.styles };
  }
}
