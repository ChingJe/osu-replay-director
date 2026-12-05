/**
 * Changing the rows of leaderboard clips (`setRows`, `addRows`, `removeRows`, `resetRows`): which
 * rows a leaderboard lists, what it shows for them and the rows it has of its own. Every clip owns
 * its rows, so an edit is made to the clips named and to no other; a clip with nothing of its own
 * left has no `rows` at all. The edits are those of any list of scores (`score-rows-ops.ts`);
 * here is what is the leaderboard's own.
 */

import {
  BOARD_ROWS_LIMITS,
  ROW_VALUE_FIELDS,
  checkBoardRows,
  checkRowEdit,
  isRowId,
} from '../../widgets/board-rows.ts';
import type { AddedRow, RowEdit } from '../../widgets/board-rows.ts';
import type { ElementClip } from '../edit-timeline.ts';
import { clipName, placeOf, refuse } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import { scoreRowsEdits } from './score-rows-ops.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetRows = Extract<TimelineEdit, { op: 'setRows' }>;
type AddRows = Extract<TimelineEdit, { op: 'addRows' }>;
type RemoveRows = Extract<TimelineEdit, { op: 'removeRows' }>;
type ResetRows = Extract<TimelineEdit, { op: 'resetRows' }>;

const edits = scoreRowsEdits<ElementClip, RowEdit, AddedRow>({
  clipOf(draft, id) {
    const { clip } = placeOf(draft, id);
    if (clip.kind !== 'element' || clip.type !== 'leaderboard') {
      refuse(`${clipName(clip)} is not a leaderboard`);
    }
    return clip;
  },
  rowsOf: (clip) => clip.rows,
  store(clip, rows) {
    if (rows === undefined) delete clip.rows;
    else clip.rows = rows;
  },
  limits: BOARD_ROWS_LIMITS,
  valueFields: ROW_VALUE_FIELDS,
  isId: isRowId,
  checkEdit: checkRowEdit,
  checkRows: checkBoardRows,
  words: {
    one: 'row',
    many: 'rows',
    clips: 'leaderboards',
    title: 'Rows',
    removed: 'rows',
    addedTo: 'to',
    stored: 'set of rows',
    paths: { stored: 'rows', added: 'row' },
  },
});

/** Sets values on rows of leaderboards: each change names the clip, the row, what to set and what to put back. */
export function setRows(draft: Draft, edit: SetRows): Outcome {
  return edits.set(draft, edit.changes);
}

/** Adds a row of the user's own to each leaderboard listed. */
export function addRows(draft: Draft, edit: AddRows): Outcome {
  return edits.add(draft, edit.clips, edit.row);
}

/** Takes rows of the user's own off the leaderboards listed (a row of the website has nothing to take off). */
export function removeRows(draft: Draft, edit: RemoveRows): Outcome {
  return edits.remove(draft, edit.clips, edit.rows);
}

/** Puts the rows of the leaderboards listed back to the board as the website gives it. */
export function resetRows(draft: Draft, edit: ResetRows): Outcome {
  return edits.reset(draft, edit.clips);
}
