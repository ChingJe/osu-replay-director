import { LEFT_PLAY_KEY, SECOND_PLAY, SIDE_KEY } from '../../styles/comparison-option.ts';
import { lookKey } from '../clip-look.ts';
import type { ElementClip, FailClip, PlayfieldClip, VideoClip } from '../edit-timeline.ts';
import { shapeOf } from '../frame-shape.ts';
import { comparesPlays } from '../plays.ts';
import { HORIZONTAL_PLAYFIELD } from '../vertical-frame.ts';
import {
  arrangementOf,
  isOfBoth,
  isOfOnePlay,
  mirroredCrop,
  mirroredTransform,
  placesOfType,
} from '../two-plays-sides.ts';
import { refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';

const OTHER_SIDE: Readonly<Record<string, string>> = { left: 'right', right: 'left' };

/**
 * Puts what is of each play in the place of the other's: the playfields with what is cut of them,
 * the elements, and who a comparison has on its left. The clips keep their tracks, looks and sounds.
 */
export function swapSides(draft: Draft): Outcome {
  if (draft.tl.others === undefined) refuse('Only a video of two plays has sides to swap');
  const shape = shapeOf(draft.tl);
  const arrangementFor = arrangementOf(draft.tl);

  const swapPlay = (clip: PlayfieldClip | FailClip): void => {
    const [one, two] = arrangementFor('').playfields;
    const places = [one!.rect, two!.rect] as const;
    const box = draft.ctx.resolvedRects.get('playfield') ?? HORIZONTAL_PLAYFIELD;
    // Without a place of its own the failure effect fills the picture.
    if (clip.kind === 'playfield' || clip.transform.rect !== null) {
      clip.transform = mirroredTransform(clip.transform, shape, places, box);
    }
    clip.transform.crop = mirroredCrop(clip.transform.crop, shape, [one!.crop, two!.crop]);
  };

  const swapElement = (clip: ElementClip): void => {
    if (comparesPlays(clip)) {
      const second = clip.options[LEFT_PLAY_KEY] === SECOND_PLAY;
      clip.options = { ...clip.options, [LEFT_PLAY_KEY]: second ? 'first' : SECOND_PLAY };
      return;
    }
    const arrangement = arrangementFor(clip.styleId);
    const [one, two] = arrangement.playfields;
    const places = placesOfType(arrangement, clip.type) ?? ([one!.rect, two!.rect] as const);
    const box = clip.transform.rect ?? draft.ctx.resolvedRects.get(lookKey(clip));
    if (box !== undefined) {
      clip.transform = mirroredTransform(clip.transform, shape, places, box);
    }
    const side = OTHER_SIDE[String(clip.options[SIDE_KEY])];
    if (side !== undefined) clip.options = { ...clip.options, [SIDE_KEY]: side };
  };

  const hasSide = (clip: Readonly<VideoClip>): boolean => {
    if (clip.kind !== 'element') return isOfOnePlay(clip);
    if (comparesPlays(clip)) return true;
    return isOfOnePlay(clip) && !isOfBoth(arrangementFor(clip.styleId), clip.type);
  };
  const ids = draft.tl.video.flatMap((track) =>
    (track.clips as VideoClip[]).filter(hasSide).map(({ id }) => id),
  );
  for (const id of ids) {
    const { clip } = touch(draft, id);
    if (clip.kind === 'playfield' || clip.kind === 'fail') swapPlay(clip);
    else if (clip.kind === 'element') swapElement(clip);
  }
  return { label: 'Swap sides' };
}
