/**
 * Changing the rows of leaderboard clips (`setRows`, `addRows`, `removeRows`, `resetRows`): which
 * rows a leaderboard lists, what it shows for them and the rows it has of its own. Every clip owns
 * its rows, so an edit is made to the clips named and to no other; a clip with nothing of its own
 * left has no `rows` at all.
 */

import { copyData, firstProblem } from '../../field-checks.ts';
import {
  BOARD_ROWS_LIMITS,
  ROW_VALUE_FIELDS,
  checkBoardRows,
  checkRowEdit,
  isRowId,
  rowIdOfAdded,
} from '../../widgets/board-rows.ts';
import type { AddedRow, BoardRows, RowEdit, RowId } from '../../widgets/board-rows.ts';
import type { ElementClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetRows = Extract<TimelineEdit, { op: 'setRows' }>;
type AddRows = Extract<TimelineEdit, { op: 'addRows' }>;
type RemoveRows = Extract<TimelineEdit, { op: 'removeRows' }>;
type ResetRows = Extract<TimelineEdit, { op: 'resetRows' }>;

/** The leaderboard clip `id`; refuses any other clip. */
function boardClipOf(draft: Draft, id: string): ElementClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element' || clip.type !== 'leaderboard') {
    refuse(`${clipName(clip)} is not a leaderboard`);
  }
  return clip;
}

/** What an edit is called after the clips it changes. */
function subject(clips: readonly ElementClip[]): string {
  return clips.length === 1 ? clipName(clips[0]!) : `${clips.length} leaderboards`;
}

/** The rows of `clip`, made when it has none. */
function rowsOf(clip: ElementClip): BoardRows {
  clip.rows ??= { edits: {}, added: [] };
  return clip.rows;
}

/** Takes `rows` off `clip` when it holds nothing. */
function tidy(clip: ElementClip): void {
  const rows = clip.rows;
  if (rows !== undefined && Object.keys(rows.edits).length === 0 && rows.added.length === 0) {
    delete clip.rows;
  }
}

/** Refuses a set of rows that is over the limits or not valid. */
function guard(clip: ElementClip): void {
  if (clip.rows === undefined) return;
  const rows = clip.rows;
  if (Object.keys(rows.edits).length > BOARD_ROWS_LIMITS.edited) {
    refuse(`At most ${BOARD_ROWS_LIMITS.edited} rows of ${clipName(clip)} can be changed`);
  }
  if (rows.added.length > BOARD_ROWS_LIMITS.added) {
    refuse(`At most ${BOARD_ROWS_LIMITS.added} rows can be added to ${clipName(clip)}`);
  }
  const problem = firstProblem(() => checkBoardRows(rows, 'rows'));
  if (problem !== null) refuse(`Not a valid set of rows: ${problem}`);
}

/** Sets what `set` holds on the row `id` of `rows` and puts back the fields of `reset`. */
function changeRow(
  rows: BoardRows,
  id: RowId,
  set: Readonly<Partial<RowEdit>>,
  reset: readonly (keyof RowEdit)[],
): void {
  const added = id.startsWith('a:')
    ? rows.added.find((row) => rowIdOfAdded(row) === id)
    : undefined;
  if (id.startsWith('a:') && added === undefined) refuse(`There is no row ${id}`);
  const edit = copyData(rows.edits[id] ?? {}) as Record<string, unknown>;
  for (const [field, value] of Object.entries(set)) {
    if (value === undefined) continue;
    // The values of a row of the user's own are the row's; only whether it is listed is an edit.
    if (added !== undefined && field !== 'shown')
      (added as unknown as Record<string, unknown>)[field] = copyData(value);
    else edit[field] = copyData(value);
  }
  for (const field of reset) {
    // A row of the user's own has no source to go back to.
    if (added === undefined || field === 'shown') delete edit[field];
  }
  if (Object.keys(edit).length === 0) delete rows.edits[id];
  else rows.edits[id] = edit as RowEdit;
}

/** Sets values on rows of leaderboards: each change names the clip, the row, what to set and what to put back. */
export function setRows(draft: Draft, edit: SetRows): Outcome {
  if (edit.changes.length === 0) refuse('There is nothing to change');
  const touched = new Map<string, ElementClip>();
  for (const change of edit.changes) {
    if (!isRowId(change.row)) refuse(`There is no row ${String(change.row)}`);
    const problem = firstProblem(() => {
      if (change.set !== undefined && Object.keys(change.set).length > 0) {
        checkRowEdit(change.set, change.row);
      }
    });
    if (problem !== null) refuse(`Not a valid value: ${problem}`);
    for (const field of change.reset ?? []) {
      if (field !== 'shown' && !(ROW_VALUE_FIELDS as readonly string[]).includes(field)) {
        refuse(`There is no row value ${String(field)}`);
      }
    }
    const clip = boardClipOf(draft, change.clip);
    touched.set(clip.id, clip);
    changeRow(rowsOf(clip), change.row, change.set ?? {}, change.reset ?? []);
  }
  for (const clip of touched.values()) {
    tidy(clip);
    guard(clip);
    touch(draft, clip.id);
  }
  return { label: `Rows of ${subject([...touched.values()])}` };
}

/** Adds a row of the user's own to each leaderboard listed. */
export function addRows(draft: Draft, edit: AddRows): Outcome {
  const problem = firstProblem(() => checkBoardRows({ edits: {}, added: [edit.row] }, 'row'));
  if (problem !== null) refuse(`Not a valid row: ${problem}`);
  const clips = listed(draft, edit.clips).map((id) => boardClipOf(draft, id));
  for (const clip of clips) {
    const rows = rowsOf(clip);
    if (rows.added.some((row) => row.id === edit.row.id)) refuse(`${clipName(clip)} has this row`);
    rows.added.push(copyData(edit.row) as AddedRow);
    guard(clip);
    touch(draft, clip.id);
  }
  return { label: `Add a row to ${subject(clips)}` };
}

/** Takes rows of the user's own off the leaderboards listed (a row of the website has nothing to take off). */
export function removeRows(draft: Draft, edit: RemoveRows): Outcome {
  const clips = listed(draft, edit.clips).map((id) => boardClipOf(draft, id));
  const ids = new Set<string>(edit.rows);
  const removed = clips.filter((clip) =>
    clip.rows?.added.some((row) => ids.has(rowIdOfAdded(row))),
  );
  if (removed.length === 0) refuse(`${subject(clips)} has none of these rows of its own`);
  for (const clip of removed) {
    const rows = clip.rows!;
    rows.added = rows.added.filter((row) => !ids.has(rowIdOfAdded(row)));
    for (const id of ids) if (id.startsWith('a:')) delete rows.edits[id];
    tidy(clip);
    touch(draft, clip.id);
  }
  return { label: `Remove rows of ${subject(removed)}` };
}

/** Puts the rows of the leaderboards listed back to the board as the website gives it. */
export function resetRows(draft: Draft, edit: ResetRows): Outcome {
  const clips = listed(draft, edit.clips).map((id) => boardClipOf(draft, id));
  const own = clips.filter((clip) => clip.rows !== undefined);
  if (own.length === 0) refuse(`${subject(clips)} has no row of its own`);
  for (const clip of own) {
    delete clip.rows;
    touch(draft, clip.id);
  }
  return { label: `Rows of ${subject(own)} back to the website's` };
}
