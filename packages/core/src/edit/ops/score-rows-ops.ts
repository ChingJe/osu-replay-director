/**
 * The edits of a list of scores a clip changed (`scores/score-rows.ts`): setting and putting back
 * values of its rows, adding a row of the user's own, taking added rows off and putting the whole
 * list back. The rows of a leaderboard and the best scores of a results card are edited by the
 * same four, made here from what tells the lists apart (`ScoreRowsEdited`): which clips have the
 * list, what a row may hold and what the list is called. Every clip owns its list, so an edit is
 * made to the clips named and to no other; a clip with nothing of its own left has no list at all.
 */

import { copyData, firstProblem } from '../../field-checks.ts';
import { changeRow, noScoreRows, removeAddedRows } from '../../scores/score-rows.ts';
import type { RowId, ScoreRows } from '../../scores/score-rows.ts';
import { clipName, listed, refuse, touch } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';

/** What tells the edits of one kind of list from another's. */
export interface ScoreRowsEdited<C extends AnyClip, E extends { shown?: boolean }, A> {
  /** The clip `id` when it is one that has the list; refuses any other clip. */
  clipOf(draft: Draft, id: string): C;
  /** What `clip` changed of its list; undefined when nothing. */
  rowsOf(clip: C): ScoreRows<E, A> | undefined;
  /** Stores `rows` on `clip`; undefined takes the list off it. */
  store(clip: C, rows: ScoreRows<E, A> | undefined): void;
  /** How many rows may have something typed for them, and how many may be added. */
  readonly limits: Readonly<{ edited: number; added: number }>;
  /** The fields of a row that hold a value to type (everything but `shown`). */
  readonly valueFields: readonly string[];
  isId(id: string): id is RowId;
  /** Throws `Invalid` unless `value` is the typed values of one row. */
  checkEdit(value: unknown, path: string): void;
  /** Throws `Invalid` unless `value` is a list a clip may store. */
  checkRows(value: unknown, path: string): void;
  readonly words: {
    /** One row and several (`row`, `rows`). */
    readonly one: string;
    readonly many: string;
    /** Several clips that have the list (`leaderboards`). */
    readonly clips: string;
    /** The list in a history label (`Rows`, `Top plays`), and after "Remove" (`rows`, `top plays`). */
    readonly title: string;
    readonly removed: string;
    /** Where a row is added, after "Add a row" (`to`, `to the top plays of`). */
    readonly addedTo: string;
    /** What a stored list that is not valid is called (`set of rows`). */
    readonly stored: string;
    /** The paths a problem of the stored list and of a row to add are reported at. */
    readonly paths: Readonly<{ stored: string; added: string }>;
  };
}

/** One change of a row: the clip, the row, what to set and which fields to put back. */
interface RowChange<E> {
  readonly clip: string;
  readonly row: RowId;
  readonly set?: Partial<E> | undefined;
  readonly reset?: readonly (keyof E)[] | undefined;
}

/** The four edits of one kind of list. */
export interface ScoreRowsEdits<E, A> {
  /** Sets values on rows: each change names the clip, the row, what to set and what to put back. */
  set(draft: Draft, changes: readonly RowChange<E>[]): Outcome;
  /** Adds the row `added` of the user's own to each clip listed. */
  add(draft: Draft, clips: readonly string[], added: A): Outcome;
  /** Takes rows of the user's own off the clips listed (a row of a source has nothing to take off). */
  remove(draft: Draft, clips: readonly string[], rows: readonly string[]): Outcome;
  /** Puts the lists of the clips listed back to what their sources give. */
  reset(draft: Draft, clips: readonly string[]): Outcome;
}

/** The edits of the list `list` tells of. */
export function scoreRowsEdits<
  C extends AnyClip,
  E extends { shown?: boolean },
  A extends { id: string },
>(list: ScoreRowsEdited<C, E, A>): ScoreRowsEdits<E, A> {
  const { words, limits } = list;

  /** What an edit is called after the clips it changes. */
  const subject = (clips: readonly C[]): string =>
    clips.length === 1 ? clipName(clips[0]!) : `${clips.length} ${words.clips}`;

  /** The list of `clip`, made when it has none. */
  const ownOf = (clip: C): ScoreRows<E, A> => {
    const own = list.rowsOf(clip) ?? { edits: {}, added: [] };
    list.store(clip, own);
    return own;
  };

  /** Takes the list off `clip` when it holds nothing. */
  const tidy = (clip: C): void => {
    if (noScoreRows(list.rowsOf(clip))) list.store(clip, undefined);
  };

  /** Refuses a list that is over the limits or not valid. */
  const guard = (clip: C): void => {
    const own = list.rowsOf(clip);
    if (own === undefined) return;
    if (Object.keys(own.edits).length > limits.edited) {
      refuse(`At most ${limits.edited} ${words.many} of ${clipName(clip)} can be changed`);
    }
    if (own.added.length > limits.added) {
      refuse(`At most ${limits.added} ${words.many} can be added to ${clipName(clip)}`);
    }
    const problem = firstProblem(() => list.checkRows(own, words.paths.stored));
    if (problem !== null) refuse(`Not a valid ${words.stored}: ${problem}`);
  };

  return {
    set(draft, changes) {
      if (changes.length === 0) refuse('There is nothing to change');
      const touched = new Map<string, C>();
      for (const change of changes) {
        if (!list.isId(change.row)) refuse(`There is no ${words.one} ${String(change.row)}`);
        const problem = firstProblem(() => {
          if (change.set !== undefined && Object.keys(change.set).length > 0) {
            list.checkEdit(change.set, change.row);
          }
        });
        if (problem !== null) refuse(`Not a valid value: ${problem}`);
        for (const field of change.reset ?? []) {
          if (field !== 'shown' && !list.valueFields.includes(field as string)) {
            refuse(`There is no ${words.one} value ${String(field)}`);
          }
        }
        const clip = list.clipOf(draft, change.clip);
        touched.set(clip.id, clip);
        // What is typed for a row is stored by the row's id, whatever kind of row it is.
        const set: Partial<E> = change.set ?? {};
        if (!changeRow(ownOf(clip), change.row, set, change.reset ?? [])) {
          refuse(`There is no ${words.one} ${change.row}`);
        }
      }
      for (const clip of touched.values()) {
        tidy(clip);
        guard(clip);
        touch(draft, clip.id);
      }
      return { label: `${words.title} of ${subject([...touched.values()])}` };
    },

    add(draft, ids, added) {
      const problem = firstProblem(() =>
        list.checkRows({ edits: {}, added: [added] }, words.paths.added),
      );
      if (problem !== null) refuse(`Not a valid ${words.one}: ${problem}`);
      const clips = listed(draft, ids).map((id) => list.clipOf(draft, id));
      for (const clip of clips) {
        const own = ownOf(clip);
        if (own.added.some((row) => row.id === added.id)) {
          refuse(`${clipName(clip)} has this ${words.one}`);
        }
        own.added.push(copyData(added) as A);
        guard(clip);
        touch(draft, clip.id);
      }
      return { label: `Add a ${words.one} ${words.addedTo} ${subject(clips)}` };
    },

    remove(draft, ids, rows) {
      const clips = listed(draft, ids).map((id) => list.clipOf(draft, id));
      const named = new Set<string>(rows);
      const removed = clips.filter((clip) => {
        const own = list.rowsOf(clip);
        return own !== undefined && removeAddedRows(own, named);
      });
      if (removed.length === 0) {
        refuse(`${subject(clips)} has none of these ${words.many} of its own`);
      }
      for (const clip of removed) {
        tidy(clip);
        touch(draft, clip.id);
      }
      return { label: `Remove ${words.removed} of ${subject(removed)}` };
    },

    reset(draft, ids) {
      const clips = listed(draft, ids).map((id) => list.clipOf(draft, id));
      const own = clips.filter((clip) => list.rowsOf(clip) !== undefined);
      if (own.length === 0) refuse(`${subject(clips)} has no ${words.one} of its own`);
      for (const clip of own) {
        list.store(clip, undefined);
        touch(draft, clip.id);
      }
      return { label: `${words.title} of ${subject(own)} back to the website's` };
    },
  };
}
