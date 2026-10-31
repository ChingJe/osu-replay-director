/**
 * Keeping joins right after an edit: two gameplay clips that touch on a track have a transition
 * into the right one, and a gameplay clip that touches no gameplay clip on its left has none.
 * A new join starts with the project's default transition; no clip moves for it.
 */

import { copyData } from '../../field-checks.ts';
import { TIME_EPSILON } from '../clips.ts';
import type { Transition } from '../edit-timeline.ts';
import { endOf } from './draft.ts';
import type { Draft } from './draft.ts';

const CUT: Transition = { kind: 'cut' };

export function settleJoins(draft: Draft): void {
  const fresh = draft.ctx.defaultTransition ?? CUT;
  for (const track of draft.tl.video) {
    for (let index = 0; index < track.clips.length; index++) {
      const clip = track.clips[index]!;
      if (clip.kind !== 'gameplay') continue;
      const left = index > 0 ? track.clips[index - 1]! : null;
      const joined =
        left?.kind === 'gameplay' && Math.abs(endOf(draft, left) - clip.start) <= TIME_EPSILON;
      if (joined && clip.transitionIn === null) clip.transitionIn = copyData(fresh);
      else if (!joined && clip.transitionIn !== null) clip.transitionIn = null;
    }
  }
}
