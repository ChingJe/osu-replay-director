/**
 * The edits of transitions: adding, changing and deleting one. (Keeping them on their clips
 * through the other edits is `settle-transitions.ts`, run at the end of every edit.)
 */

import { copyData } from '../../field-checks.ts';
import type {
  TransitionAlign,
  TransitionKind,
  VideoTrack,
  VideoTransition,
} from '../edit-timeline.ts';
import { TRANSITION_LIMITS } from '../limits.ts';
import { settleTrackTransitions, slotsOf, touchesNext } from '../settle-transitions.ts';
import { allIds, findTrack, newId, refuse, trackLabel } from './draft.ts';
import type { Draft } from './draft.ts';
import { seconds } from './geometry.ts';
import type { Outcome } from './outcome.ts';

const NAMES: Readonly<Record<TransitionKind, string>> = {
  crossDissolve: 'Cross Dissolve',
  dipToBlack: 'Dip to Black',
};

/** The track holding transition `id` and the transition. */
function findTransition(
  draft: Draft,
  id: string,
): { track: VideoTrack; transition: VideoTransition } {
  for (const track of draft.tl.video) {
    const transition = track.transitions.find((candidate) => candidate.id === id);
    if (transition !== undefined) return { track, transition };
  }
  return refuse(`There is no transition ${id}`);
}

/** Refuses a length no transition can have. */
function checkLength(durationMs: number): void {
  const { min, max } = TRANSITION_LIMITS;
  if (!(durationMs >= min && durationMs <= max)) {
    refuse(`A transition is from ${seconds(min)} to ${seconds(max)} long`);
  }
}

function unlocked(draft: Draft, track: VideoTrack): void {
  if (track.locked) refuse(`${trackLabel(draft.tl, track)} is locked`);
}

/**
 * Puts a transition of `kind` on `at` in `trackId`, replacing the one already there. The edges
 * it names must fit (see `checkTransitions`): a join of clips that touch; a start or an end that
 * no clip touches.
 */
export function addTransition(
  draft: Draft,
  edit: { track: string; kind: TransitionKind; durationMs: number; at: VideoTransition['at'] },
): Outcome {
  const track = findTrack(draft, edit.track);
  if (track.kind !== 'video') refuse('Transitions go on video tracks');
  unlocked(draft, track);
  checkLength(edit.durationMs);
  const { at } = edit;
  const slots = slotsOf(at);
  const clips = track.clips;
  const index = (id: string): number => {
    const found = clips.findIndex((clip) => clip.id === id);
    if (found < 0) refuse(`There is no clip ${id} on ${trackLabel(draft.tl, track)}`);
    return found;
  };
  const rate = draft.tl.clockRate;
  if (at.edge === 'join') {
    const left = index(at.left);
    if (index(at.right) !== left + 1 || !touchesNext(clips, left, rate)) {
      refuse('A transition on a cut needs two clips that touch');
    }
  } else if (at.edge === 'start') {
    const found = index(at.clip);
    if (found > 0 && touchesNext(clips, found - 1, rate)) {
      refuse('Another clip touches that edge: put the transition on the cut');
    }
  } else if (touchesNext(clips, index(at.clip), rate)) {
    refuse('Another clip touches that edge: put the transition on the cut');
  }
  track.transitions = track.transitions.filter(
    (existing) => !slotsOf(existing.at).some((slot) => slots.includes(slot)),
  );
  const id = newId(draft, 'transition', allIds(draft));
  track.transitions.push({
    id,
    kind: edit.kind,
    durationMs: edit.durationMs,
    at: copyData(at) as VideoTransition['at'],
  });
  settleTrackTransitions(track, rate);
  return { label: `Add ${NAMES[edit.kind]}`, select: [id] };
}

/** Changes a transition's kind, length and (on a cut) alignment: the fields given. */
export function setTransition(
  draft: Draft,
  edit: {
    transition: string;
    patch: { kind?: TransitionKind; durationMs?: number; align?: TransitionAlign };
  },
): Outcome {
  const { track, transition } = findTransition(draft, edit.transition);
  unlocked(draft, track);
  const { kind, durationMs, align } = edit.patch;
  if (kind !== undefined) transition.kind = kind;
  if (durationMs !== undefined) {
    checkLength(durationMs);
    transition.durationMs = durationMs;
  }
  if (align !== undefined) {
    if (transition.at.edge !== 'join') refuse('Only a transition on a cut has an alignment');
    transition.at.align = align;
  }
  return {
    label:
      kind !== undefined
        ? `Change to ${NAMES[kind]}`
        : align !== undefined
          ? 'Align transition'
          : 'Change transition length',
    select: [transition.id],
  };
}

/** Deletes a transition. */
export function removeTransition(draft: Draft, id: string): Outcome {
  const { track } = findTransition(draft, id);
  unlocked(draft, track);
  track.transitions = track.transitions.filter((candidate) => candidate.id !== id);
  return { label: 'Delete transition' };
}
