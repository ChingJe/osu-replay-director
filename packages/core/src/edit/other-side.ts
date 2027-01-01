import { LEFT_PLAY_KEY, SECOND_PLAY, SIDE_KEY } from '../styles/comparison-option.ts';
import { lookKey } from './clip-look.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type {
  EditTimeline,
  ElementClip,
  FailClip,
  PlayfieldClip,
  VideoClip,
} from './edit-timeline.ts';
import { shapeOf } from './frame-shape.ts';
import { comparesPlays } from './plays.ts';
import {
  arrangementOf,
  isOfBoth,
  isOfOnePlay,
  mirroredCrop,
  mirroredTransform,
  placesOfType,
} from './two-plays-sides.ts';
import { HORIZONTAL_PLAYFIELD } from './vertical-frame.ts';

/** Where clips without a place of their own are drawn. */
export interface DrawnBoxes {
  readonly playfield?: Readonly<LayoutRect> | undefined;
  element(clip: Readonly<ElementClip>): Readonly<LayoutRect> | undefined;
}

/** The boxes of `rects`, by look key (`PlanInput.resolvedRects`). */
export function drawnBoxes(rects: ReadonlyMap<string, LayoutRect>): DrawnBoxes {
  return { playfield: rects.get('playfield'), element: (clip) => rects.get(lookKey(clip)) };
}

type Sided = PlayfieldClip | FailClip | ElementClip;

export interface OtherSide {
  hasSide(clip: Readonly<VideoClip>): clip is Sided;
  /** What changes of a clip that goes to the other side; of a comparison, which play it has on its left. */
  of(clip: Readonly<Sided>): Partial<Pick<ElementClip, 'transform' | 'options'>>;
}

const OTHER: Readonly<Record<string, string>> = { left: 'right', right: 'left' };

/** How the clips of `timeline`, of two plays, go to each other's side. */
export function otherSideOf(
  timeline: Readonly<Pick<EditTimeline, 'video' | 'shape'>>,
  boxes: DrawnBoxes,
): OtherSide {
  const shape = shapeOf(timeline);
  const arrangementFor = arrangementOf(timeline);

  const ofPlay = (clip: Readonly<PlayfieldClip | FailClip>) => {
    const [one, two] = arrangementFor('').playfields;
    const places = [one!.rect, two!.rect] as const;
    // Without a place of its own the failure effect fills the picture.
    const stays = clip.kind === 'fail' && clip.transform.rect === null;
    const transform = stays
      ? clip.transform
      : mirroredTransform(clip.transform, shape, places, boxes.playfield ?? HORIZONTAL_PLAYFIELD);
    const crop = mirroredCrop(clip.transform.crop, shape, [one!.crop, two!.crop]);
    return { transform: { ...transform, crop } };
  };

  const ofElement = (clip: Readonly<ElementClip>) => {
    if (comparesPlays(clip)) {
      const second = clip.options[LEFT_PLAY_KEY] === SECOND_PLAY;
      return { options: { ...clip.options, [LEFT_PLAY_KEY]: second ? 'first' : SECOND_PLAY } };
    }
    const arrangement = arrangementFor(clip.styleId);
    const [one, two] = arrangement.playfields;
    const places = placesOfType(arrangement, clip.type) ?? ([one!.rect, two!.rect] as const);
    const box = clip.transform.rect ?? boxes.element(clip);
    const side = OTHER[String(clip.options[SIDE_KEY])];
    return {
      ...(box === undefined
        ? {}
        : { transform: mirroredTransform(clip.transform, shape, places, box) }),
      ...(side === undefined ? {} : { options: { ...clip.options, [SIDE_KEY]: side } }),
    };
  };

  return {
    hasSide: (clip): clip is Sided => {
      if (clip.kind !== 'element') return isOfOnePlay(clip);
      if (comparesPlays(clip)) return true;
      return isOfOnePlay(clip) && !isOfBoth(arrangementFor(clip.styleId), clip.type);
    },
    of: (clip) => (clip.kind === 'element' ? ofElement(clip) : ofPlay(clip)),
  };
}
