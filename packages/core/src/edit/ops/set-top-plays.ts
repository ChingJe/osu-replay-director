/**
 * Changing the best scores of results cards (`setTopPlays`, `addTopPlays`, `removeTopPlays`,
 * `resetTopPlays`): which scores a card lists, what it shows for them and the scores it has of its
 * own. Every card owns its list, so an edit is made to the clips named and to no other; a card
 * with nothing of its own left has no `topPlays` at all. The edits are those of any list of
 * scores (`score-rows-ops.ts`); here is what is the card's own.
 */

import {
  TOP_PLAYS_LIMITS,
  TOP_PLAY_VALUE_FIELDS,
  checkTopPlayEdit,
  checkTopPlays,
  isTopPlayId,
} from '../../scenes/top-plays.ts';
import type { AddedTopPlay, TopPlayEdit } from '../../scenes/top-plays.ts';
import type { SceneClip } from '../edit-timeline.ts';
import { clipName, placeOf, refuse } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import { scoreRowsEdits } from './score-rows-ops.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetTopPlays = Extract<TimelineEdit, { op: 'setTopPlays' }>;
type AddTopPlays = Extract<TimelineEdit, { op: 'addTopPlays' }>;
type RemoveTopPlays = Extract<TimelineEdit, { op: 'removeTopPlays' }>;
type ResetTopPlays = Extract<TimelineEdit, { op: 'resetTopPlays' }>;

const edits = scoreRowsEdits<SceneClip, TopPlayEdit, AddedTopPlay>({
  clipOf(draft, id) {
    const { clip } = placeOf(draft, id);
    if (clip.kind !== 'scene' || clip.scene !== 'results') {
      refuse(`${clipName(clip)} is not a results card`);
    }
    return clip;
  },
  rowsOf: (clip) => clip.topPlays,
  store(clip, topPlays) {
    if (topPlays === undefined) delete clip.topPlays;
    else clip.topPlays = topPlays;
  },
  limits: TOP_PLAYS_LIMITS,
  valueFields: TOP_PLAY_VALUE_FIELDS,
  isId: isTopPlayId,
  checkEdit: checkTopPlayEdit,
  checkRows: checkTopPlays,
  words: {
    one: 'score',
    many: 'scores',
    clips: 'results cards',
    title: 'Top plays',
    removed: 'top plays',
    addedTo: 'to the top plays of',
    stored: 'list of best scores',
    paths: { stored: 'topPlays', added: 'play' },
  },
});

/** Sets values on scores of results cards: each change names the card, the score, what to set and what to put back. */
export function setTopPlays(draft: Draft, edit: SetTopPlays): Outcome {
  return edits.set(draft, edit.changes);
}

/** Adds a score of the user's own to each results card listed. */
export function addTopPlays(draft: Draft, edit: AddTopPlays): Outcome {
  return edits.add(draft, edit.clips, edit.play);
}

/** Takes scores of the user's own off the cards listed (a score of the website has nothing to take off). */
export function removeTopPlays(draft: Draft, edit: RemoveTopPlays): Outcome {
  return edits.remove(draft, edit.clips, edit.rows);
}

/** Puts the best scores of the cards listed back to the website's: every tick, typed value and added score. */
export function resetTopPlays(draft: Draft, edit: ResetTopPlays): Outcome {
  return edits.reset(draft, edit.clips);
}
