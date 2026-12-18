/**
 * The rows of a list of scores as a clip shows them: each row with the values it starts with and
 * the values typed for it over them, ranked by the value the list is ordered by. One rule for the
 * rows of a leaderboard and the best scores of a results card, and for every reader of either:
 * what is drawn, where the play stands and what the inspector lists.
 *
 * Rows that show the same value keep the order they are given in, and the rows the user added
 * are given last: so of equal rows those of a source come first, and the play, which goes among
 * the rows by its own value (`placeAmongRows`), stands after them and before the added ones. A row
 * added with the values the play ends on therefore never moves the play.
 */

import type { RowId } from './score-rows.ts';
import { partitionPoint } from '../math.ts';

/**
 * The value of a row that has none to be ranked by (a score the website gives no pp for, in a
 * list ranked by pp). Such a row stands below every row that has a value, and no play passes it.
 */
export const NO_VALUE = Number.NEGATIVE_INFINITY;

/** A row before anything typed for it: what it is, and the values it starts with. */
export interface RowStart<R, O extends string> {
  readonly id: RowId;
  /** The row as its source gives it; for a row the user added, as it was added. */
  readonly initial: R;
  /** Where it comes from; `added` for a row the user added. */
  readonly origin: O;
  /** Whether it is listed when nothing was typed. */
  readonly automatic: boolean;
  /**
   * Whether its grade is the usual band of the accuracy it shows, until one is typed: a row the
   * user added that was stored with no grade of its own.
   */
  readonly gradeFollowsAccuracy: boolean;
}

/** One row of a list, listed or left off. */
export interface RowEntry<R, O extends string> {
  readonly id: RowId;
  /** The row as it is drawn when it is listed: what the clip typed is on it. */
  readonly row: R;
  /** The row with the values it started with, before what was typed. */
  readonly source: R;
  readonly origin: O;
  /** Whether the list has it. */
  readonly shown: boolean;
  /** Whether it is listed when nothing was typed. */
  readonly automatic: boolean;
  /** Whether a value of the row was typed (the tick alone is not one). */
  readonly edited: boolean;
  /**
   * Whether its grade is the usual band of the accuracy it shows: a row that starts so (see
   * {@link RowStart.gradeFollowsAccuracy}) and has no grade typed for it.
   */
  readonly gradeFollowsAccuracy: boolean;
}

/** Whether `edit` typed a value of any kind (not only the tick). */
function hasValues(edit: object | undefined): boolean {
  return edit !== undefined && Object.keys(edit).some((key) => key !== 'shown');
}

/**
 * The rows `starts` with what `edits` typed for each (`typed` lays an edit over a row's values),
 * hidden rows too, best first by `value` (equal rows keep the order of `starts`, where the rows
 * the user added are to be last).
 */
export function rowEntries<R, E extends { shown?: boolean; grade?: unknown }, O extends string>(
  starts: readonly RowStart<R, O>[],
  edits: Readonly<Record<string, E>>,
  typed: (start: RowStart<R, O>, edit: E) => R,
  value: (row: R) => number,
): RowEntry<R, O>[] {
  const entries = starts.map((start): RowEntry<R, O> => {
    const edit = edits[start.id];
    return {
      id: start.id,
      row: edit === undefined ? start.initial : typed(start, edit),
      source: start.initial,
      origin: start.origin,
      shown: edit?.shown ?? start.automatic,
      automatic: start.automatic,
      edited: hasValues(edit),
      gradeFollowsAccuracy: start.gradeFollowsAccuracy && edit?.grade === undefined,
    };
  });
  // A stable sort: equal values stay in the order they were given in. (Not a difference: two
  // rows with no value would give NaN.)
  const order = (a: number, b: number): number => (a === b ? 0 : a < b ? 1 : -1);
  return entries.sort((a, b) => order(value(a.row), value(b.row)));
}

/**
 * Where a play of `value` goes among `rows` (best first, as {@link rowEntries} orders them): how
 * many rows rank above it. A row of a source that shows the same value does (a tie does not
 * overtake); a row the user added that shows the same value does not. The rows with no value
 * ({@link NO_VALUE}) are last: the play is above them only where it beats a row that has one, and
 * otherwise is below them all.
 */
export function placeAmongRows<R>(
  rows: readonly R[],
  value: number,
  valueOfRow: (row: R) => number,
  isAdded: (row: R) => boolean,
): number {
  const above = partitionPoint(rows.length, (index) => {
    const row = rows[index]!;
    const other = valueOfRow(row);
    return other > value || (other === value && !isAdded(row));
  });
  const valued = partitionPoint(rows.length, (index) => valueOfRow(rows[index]!) !== NO_VALUE);
  return above < valued ? above : rows.length;
}

/**
 * How many of `rows` from `place` on are rows the user added that show exactly `value`: the rows
 * a play of `value` at `place` ties with and stands above.
 */
export function tiedAddedRows<R>(
  rows: readonly R[],
  place: number,
  value: number,
  valueOfRow: (row: R) => number,
  isAdded: (row: R) => boolean,
): number {
  let count = 0;
  while (
    place + count < rows.length &&
    valueOfRow(rows[place + count]!) === value &&
    isAdded(rows[place + count]!)
  ) {
    count++;
  }
  return count;
}
