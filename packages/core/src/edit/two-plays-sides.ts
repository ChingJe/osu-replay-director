import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import type { FrameShape, LayoutRect } from '../styles/reference-frame.ts';
import { hasTokens } from '../text-template.ts';
import { lookOfStyle } from '../theme/style-themes.ts';
import type { LookId } from '../theme/looks.ts';
import { REPLAY_ELEMENT_TYPES } from './clips.ts';
import type {
  AudioClip,
  ClipTransform,
  Crop,
  EditTimeline,
  ElementClip,
  Vec2,
  VideoClip,
} from './edit-timeline.ts';
import { elementClipsOf } from './element-look.ts';
import { shapeOf } from './frame-shape.ts';
import { playfieldClipsOf } from './playfield-look.ts';
import { savedElementClips } from './preset-tracks.ts';
import type { LayoutPresetTracks } from './preset-tracks.ts';
import { canNameAPlay, comparesPlays, playOf, sidesOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { arrangeTwoPlays } from './two-plays-arrangement.ts';
import type { TwoPlaysArrangement } from './two-plays-arrangement.ts';
import { HORIZONTAL_PLAYFIELD } from './vertical-frame.ts';

/**
 * Whether `clip` shows or sounds one play of a video of two, which its `Player` chooses. A text does
 * only with something of the play written in it.
 */
export function isOfOnePlay(clip: Readonly<VideoClip | AudioClip>): boolean {
  if (clip.kind !== 'element') return canNameAPlay(clip.kind);
  if (clip.type === 'text') {
    return Object.values(clip.options).some(
      (value) => typeof value === 'string' && hasTokens(value, 'scene'),
    );
  }
  return !comparesPlays(clip) && REPLAY_ELEMENT_TYPES.includes(clip.type);
}

/** The look of the elements of a video of two plays: its comparison's, else that of the topmost that has one. */
export function lookOfTwoPlays(timeline: Pick<EditTimeline, 'video'>): LookId {
  return lookOfElements(elementClipsOf(timeline));
}

/** The look of the saved element clips of a layout preset of two plays, as {@link lookOfTwoPlays} has it. */
export function lookOfTwoPlaysTracks(tracks: Readonly<LayoutPresetTracks>): LookId {
  return lookOfElements(savedElementClips(tracks));
}

function lookOfElements(elements: readonly Pick<ElementClip, 'kind' | 'type' | 'styleId'>[]) {
  const clips = [...elements].reverse();
  const looks = [...clips.filter(comparesPlays), ...clips].map(({ styleId }) =>
    lookOfStyle(styleId),
  );
  return looks.find((look) => look !== null) ?? 'arc';
}

/** Two plays stand side by side, in a vertical video one above the other. */
const alongOf = (shape: FrameShape): 0 | 1 => (shape === 'vertical' ? 1 : 0);

const offsetOf = ({ position }: Readonly<ClipTransform>): Vec2 =>
  position.keys[0]?.value ?? position.value;

/** The play on the left side of a video of two, above in a vertical one, as its playfields stand. */
export function leftPlayOf(
  timeline: Readonly<Pick<EditTimeline, 'video' | 'others' | 'shape'>>,
): PlayNumber {
  const along = alongOf(shapeOf(timeline));
  const middles = ([1, 2] as const).map((play) => {
    const clip = playfieldClipsOf(timeline).find((one) => playOf(one) === play);
    if (clip === undefined) return null;
    const { x, y, width, height } = clip.transform.rect ?? HORIZONTAL_PLAYFIELD;
    return [x + width / 2, y + height / 2][along]! + offsetOf(clip.transform)[along];
  });
  const [first, second] = middles;
  if (first != null && second != null && first !== second) return first < second ? 1 : 2;
  const comparison = elementClipsOf(timeline).find(comparesPlays);
  return comparison === undefined ? 1 : sidesOf(comparison)[0];
}

type Places = readonly [LayoutRect, LayoutRect];

/** The two places `arrangement` has for elements of `type`; null when it has none, one, or one of both plays. */
export function placesOfType(
  { elements }: TwoPlaysArrangement,
  type: ElementClip['type'],
): Places | null {
  const [first, second] = elements.filter((element) => element.type === type);
  return first === undefined || second === undefined ? null : [first.rect, second.rect];
}

/** Whether a video of two has one element of `type` for both, as the name of the song. */
export function isOfBoth({ elements }: TwoPlaysArrangement, type: ElementClip['type']): boolean {
  return elements.filter((element) => element.type === type).length === 1;
}

// Sums of tenths come out a rounding error off, and going there and back has to end where it began.
const settled = (value: number): number => Math.round(value * 1e6) / 1e6;

const otherOf = <T>(value: T, pair: readonly [T, T]): T | null => {
  if (sameData(value, pair[0])) return copyData(pair[1]) as T;
  return sameData(value, pair[1]) ? (copyData(pair[0]) as T) : null;
};

/**
 * `transform` on the other side: its place mirrored in the line midway between the two `places`,
 * which takes each of them to the other. `box` is where it is drawn when it has no place of its own.
 */
export function mirroredTransform(
  transform: Readonly<ClipTransform>,
  shape: FrameShape,
  places: Places,
  box: Readonly<LayoutRect>,
): ClipTransform {
  const result = copyData(transform) as ClipTransform;
  const along = alongOf(shape);
  const [start, size] = along === 0 ? (['x', 'width'] as const) : (['y', 'height'] as const);
  const twiceMiddle = places[0][start] + places[1][start] + places[0][size];
  const { rect } = transform;
  if (rect !== null) {
    const mirrored = settled(twiceMiddle - rect[start] - rect[size]);
    result.rect = otherOf<LayoutRect>(rect, places) ?? { ...rect, [start]: mirrored };
  }
  const shift = rect === null ? settled(twiceMiddle - 2 * box[start] - box[size]) : 0;
  const moved = (value: Vec2): Vec2 =>
    along === 0 ? [shift - value[0], value[1]] : [value[0], shift - value[1]];
  result.position.value = moved(transform.position.value);
  for (const key of result.position.keys) key.value = moved(key.value);
  return result;
}

/** What `crop` cuts of the whole picture, cut for the play on the other side; `pair` is what the two have. */
export function mirroredCrop(
  crop: Readonly<ClipTransform['crop']>,
  shape: FrameShape,
  pair: readonly [Crop, Crop],
): ClipTransform['crop'] {
  const mirrored = (value: Crop): Crop => {
    const [left, top, right, bottom] = value;
    return (
      otherOf(value, pair) ??
      (alongOf(shape) === 0 ? [right, top, left, bottom] : [left, bottom, right, top])
    );
  };
  return {
    value: mirrored(crop.value),
    keys: crop.keys.map((key) => ({ ...copyData(key), value: mirrored(key.value) })),
  };
}

/** Whether `clip` of a video of two plays is of both, as the name of the song, or of neither. */
export function isShared(
  clip: Readonly<VideoClip>,
  arrangementFor: ReturnType<typeof arrangementOf>,
): boolean {
  if (!isOfOnePlay(clip)) return true;
  return clip.kind === 'element' && isOfBoth(arrangementFor(clip.styleId), clip.type);
}

export function arrangementOf(
  timeline: Readonly<Pick<EditTimeline, 'video' | 'shape'>>,
): (styleId: string) => TwoPlaysArrangement {
  const shape = shapeOf(timeline);
  const look = lookOfTwoPlays(timeline);
  return (styleId) => arrangeTwoPlays(shape, 1, lookOfStyle(styleId) ?? look);
}
