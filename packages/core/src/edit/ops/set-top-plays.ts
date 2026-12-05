/**
 * Changing the best scores of results cards (`setTopPlays`, `addTopPlays`, `removeTopPlays`,
 * `resetTopPlays`): which scores a card lists, what it shows for them and the scores it has of its
 * own. Every card owns its list, so an edit is made to the clips named and to no other; a card
 * with nothing of its own left has no `topPlays` at all.
 */

import { copyData, firstProblem } from '../../field-checks.ts';
import { changeRow, removeAddedRows } from '../../scores/score-rows.ts';
import {
  TOP_PLAYS_LIMITS,
  TOP_PLAY_VALUE_FIELDS,
  checkTopPlayEdit,
  checkTopPlays,
  isTopPlayId,
  noTopPlays,
} from '../../scenes/top-plays.ts';
import type { AddedTopPlay, TopPlays } from '../../scenes/top-plays.ts';
import type { SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetTopPlays = Extract<TimelineEdit, { op: 'setTopPlays' }>;
type AddTopPlays = Extract<TimelineEdit, { op: 'addTopPlays' }>;
type RemoveTopPlays = Extract<TimelineEdit, { op: 'removeTopPlays' }>;
type ResetTopPlays = Extract<TimelineEdit, { op: 'resetTopPlays' }>;

/** The results card `id`; refuses any other clip. */
function resultsOf(draft: Draft, id: string): SceneClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'scene' || clip.scene !== 'results') {
    refuse(`${clipName(clip)} is not a results card`);
  }
  return clip;
}

/** What an edit is called after the clips it changes. */
function subject(clips: readonly SceneClip[]): string {
  return clips.length === 1 ? clipName(clips[0]!) : `${clips.length} results cards`;
}

/** The best scores of `clip`, made when it has none. */
function topPlaysOf(clip: SceneClip): TopPlays {
  clip.topPlays ??= { edits: {}, added: [] };
  return clip.topPlays;
}

/** Takes `topPlays` off `clip` when it holds nothing. */
function tidy(clip: SceneClip): void {
  if (noTopPlays(clip.topPlays)) delete clip.topPlays;
}

/** Refuses a list that is over the limits or not valid. */
function guard(clip: SceneClip): void {
  if (clip.topPlays === undefined) return;
  const own = clip.topPlays;
  if (Object.keys(own.edits).length > TOP_PLAYS_LIMITS.edited) {
    refuse(`At most ${TOP_PLAYS_LIMITS.edited} scores of ${clipName(clip)} can be changed`);
  }
  if (own.added.length > TOP_PLAYS_LIMITS.added) {
    refuse(`At most ${TOP_PLAYS_LIMITS.added} scores can be added to ${clipName(clip)}`);
  }
  const problem = firstProblem(() => checkTopPlays(own, 'topPlays'));
  if (problem !== null) refuse(`Not a valid list of best scores: ${problem}`);
}

/** Sets values on scores of results cards: each change names the card, the score, what to set and what to put back. */
export function setTopPlays(draft: Draft, edit: SetTopPlays): Outcome {
  if (edit.changes.length === 0) refuse('There is nothing to change');
  const touched = new Map<string, SceneClip>();
  for (const change of edit.changes) {
    if (!isTopPlayId(change.row)) refuse(`There is no score ${String(change.row)}`);
    const problem = firstProblem(() => {
      if (change.set !== undefined && Object.keys(change.set).length > 0) {
        checkTopPlayEdit(change.set, change.row);
      }
    });
    if (problem !== null) refuse(`Not a valid value: ${problem}`);
    for (const field of change.reset ?? []) {
      if (field !== 'shown' && !(TOP_PLAY_VALUE_FIELDS as readonly string[]).includes(field)) {
        refuse(`There is no score value ${String(field)}`);
      }
    }
    const clip = resultsOf(draft, change.clip);
    touched.set(clip.id, clip);
    // What is typed for a score is stored by the score's id, whatever kind of score it is.
    if (!changeRow(topPlaysOf(clip), change.row, change.set ?? {}, change.reset ?? [])) {
      refuse(`There is no score ${change.row}`);
    }
  }
  for (const clip of touched.values()) {
    tidy(clip);
    guard(clip);
    touch(draft, clip.id);
  }
  return { label: `Top plays of ${subject([...touched.values()])}` };
}

/** Adds a score of the user's own to each results card listed. */
export function addTopPlays(draft: Draft, edit: AddTopPlays): Outcome {
  const problem = firstProblem(() => checkTopPlays({ edits: {}, added: [edit.play] }, 'play'));
  if (problem !== null) refuse(`Not a valid score: ${problem}`);
  const clips = listed(draft, edit.clips).map((id) => resultsOf(draft, id));
  for (const clip of clips) {
    const own = topPlaysOf(clip);
    if (own.added.some((play) => play.id === edit.play.id)) {
      refuse(`${clipName(clip)} has this score`);
    }
    own.added.push(copyData(edit.play) as AddedTopPlay);
    guard(clip);
    touch(draft, clip.id);
  }
  return { label: `Add a score to the top plays of ${subject(clips)}` };
}

/** Takes scores of the user's own off the cards listed (a score of the website has nothing to take off). */
export function removeTopPlays(draft: Draft, edit: RemoveTopPlays): Outcome {
  const clips = listed(draft, edit.clips).map((id) => resultsOf(draft, id));
  const ids = new Set<string>(edit.rows);
  const removed = clips.filter(
    (clip) => clip.topPlays !== undefined && removeAddedRows(clip.topPlays, ids),
  );
  if (removed.length === 0) refuse(`${subject(clips)} has none of these scores of its own`);
  for (const clip of removed) {
    tidy(clip);
    touch(draft, clip.id);
  }
  return { label: `Remove top plays of ${subject(removed)}` };
}

/** Puts the best scores of the cards listed back to the website's: every tick, typed value and added score. */
export function resetTopPlays(draft: Draft, edit: ResetTopPlays): Outcome {
  const clips = listed(draft, edit.clips).map((id) => resultsOf(draft, id));
  const own = clips.filter((clip) => clip.topPlays !== undefined);
  if (own.length === 0) refuse(`${subject(clips)} has no score of its own`);
  for (const clip of own) {
    delete clip.topPlays;
    touch(draft, clip.id);
  }
  return { label: `Top plays of ${subject(own)} back to the website's` };
}
