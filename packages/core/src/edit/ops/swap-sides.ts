import { lookKey } from '../clip-look.ts';
import type { VideoClip } from '../edit-timeline.ts';
import { otherSideOf } from '../other-side.ts';
import { refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';

/**
 * Puts what is of each play in the place of the other's: the playfields with what is cut of them,
 * the elements, and who a comparison has on its left. The clips keep their tracks, looks and sounds.
 */
export function swapSides(draft: Draft): Outcome {
  if (draft.tl.others === undefined) refuse('Only a video of two plays has sides to swap');
  const rects = draft.ctx.resolvedRects;
  const otherSide = otherSideOf(draft.tl, {
    playfield: rects.get('playfield'),
    element: (clip) => rects.get(lookKey(clip)),
  });
  const sided = draft.tl.video.flatMap((track) =>
    (track.clips as VideoClip[]).filter((clip) => otherSide.hasSide(clip)),
  );
  for (const { id } of sided) {
    const { clip } = touch(draft, id);
    if (otherSide.hasSide(clip as VideoClip)) {
      Object.assign(clip, otherSide.of(clip as Parameters<typeof otherSide.of>[0]));
    }
  }
  return { label: 'Swap sides' };
}
