/**
 * Keeping joins right after an edit: two clips that make a join (`joinKind`: two gameplay clips,
 * or a card and a gameplay clip, a failure effect or another card) have a transition into the
 * right one, and a clip that makes none with the clip on its left has none. A new join starts with
 * the project's default transition for its kind; no clip moves for it.
 */

import { copyData } from '../../field-checks.ts';
import { TIME_EPSILON } from '../clips.ts';
import type { Transition } from '../edit-timeline.ts';
import { fitTransition, joinKind } from '../join-kind.ts';
import type { JoinKind } from '../join-kind.ts';
import { endOf } from './draft.ts';
import type { Draft } from './draft.ts';

const CUT: Transition = { kind: 'cut' };

/** The transition a new join of kind `join` starts with: the context's default for it, fitted to it. */
function freshTransition(draft: Draft, join: JoinKind): Transition {
  const wanted =
    join.kind === 'play' ? draft.ctx.defaultTransition : draft.ctx.defaultCardTransition;
  return copyData(fitTransition(wanted ?? CUT, join) ?? CUT);
}

export function settleJoins(draft: Draft): void {
  for (const track of draft.tl.video) {
    for (let index = 0; index < track.clips.length; index++) {
      const clip = track.clips[index]!;
      if (clip.kind !== 'gameplay' && clip.kind !== 'scene') continue;
      const left = index > 0 ? track.clips[index - 1]! : null;
      const touching = left !== null && Math.abs(endOf(draft, left) - clip.start) <= TIME_EPSILON;
      const join = touching ? joinKind(left, clip) : null;
      if (join === null) {
        clip.transitionIn = null;
      } else if (clip.transitionIn === null) {
        clip.transitionIn = freshTransition(draft, join);
      } else {
        // A join whose neighbour changed (a card now where a play was) keeps what still fits.
        const fitted = fitTransition(clip.transitionIn, join);
        if (fitted !== clip.transitionIn)
          clip.transitionIn = copyData(fitted ?? freshTransition(draft, join));
      }
    }
  }
}
