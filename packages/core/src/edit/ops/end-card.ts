/**
 * The card that ends the video follows when media makes the video longer (`extendEndCard`): the
 * results card is lengthened to the new end, as if its right edge were dragged there, so what is
 * linked to it (the song under it, in a new project) is lengthened with it, its fade out moves to
 * the new end, and the transition on its end goes with its edge. Only cards, and only what is
 * linked to them: a clip that is not linked to the card, as the background under it, stays.
 */

import { copyData } from '../../field-checks.ts';
import type { SceneKind } from '../../scene-kinds.ts';
import { clipEnd, timelineEnd } from '../clips.ts';
import { Refusal, moved } from './draft.ts';
import type { Draft } from './draft.ts';
import { trimClips } from './trim.ts';

/**
 * Lengthens the cards that end where the video ends (within a frame) to `to`. The cards are the
 * enabled `scene` clips on a track that is not disabled; the video's end is that of the time line
 * as it is now, so call it before the new media are put on it. `null` when no card ends the video;
 * else the card's scene and the old end, or why it could not be done (the draft is then as it was).
 */
export function extendEndCard(
  draft: Draft,
  to: number,
): { scene: SceneKind; from: number } | { kept: string } | null {
  const end = timelineEnd(draft.tl);
  if (to <= end + draft.ctx.frameMs / 2) return null;
  const rate = draft.tl.clockRate;
  const cards = draft.tl.video
    .filter((track) => !track.disabled)
    .flatMap((track) => track.clips)
    .filter(
      (clip) =>
        clip.kind === 'scene' &&
        !clip.disabled &&
        Math.abs(clipEnd(clip, rate) - end) <= draft.ctx.frameMs,
    );
  if (cards.length === 0) return null;
  const scene = (cards[0] as { scene: SceneKind }).scene;
  const saved = copyData(draft.tl);
  try {
    trimClips(draft, {
      op: 'trim',
      clips: cards.map((card) => card.id),
      edge: 'end',
      to,
      alone: false,
    });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    // Nothing is half done: the card stays as long as it was and the reason is told.
    draft.tl = saved;
    moved(draft);
    return { kept: error.message };
  }
  return { scene, from: end };
}
