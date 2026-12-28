import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { BUILTIN_PACKS } from '../style-packs/builtin/index.ts';
import type { PairShape, PairType } from '../style-packs/builtin/sets/pair/geometry.ts';
import { LEFT_PLAY_KEY, SECOND_PLAY } from '../styles/comparison-option.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { FrameShape, LayoutRect } from '../styles/reference-frame.ts';
import type { LookId } from '../theme/looks.ts';
import type { Crop, EditTimeline, ElementClipType } from './edit-timeline.ts';
import { shapeOf } from './frame-shape.ts';
import type { PlayNumber } from './plays.ts';

interface ArrangedPlayfield {
  readonly play: PlayNumber;
  readonly rect: LayoutRect;
  /** Of the whole picture: what of it the other play has. */
  readonly crop: Crop;
}

interface ArrangedElement {
  readonly type: ElementClipType;
  readonly styleId: string;
  readonly options: OptionValues;
  /** The play it reads; null for the comparison, which reads both. */
  readonly play: PlayNumber | null;
  readonly rect: LayoutRect;
}

/** Where the playfields of two plays and the elements over them stand, the lowest first. */
export interface TwoPlaysArrangement {
  readonly playfields: readonly ArrangedPlayfield[];
  readonly elements: readonly ArrangedElement[];
}

type Halves<T> = readonly [T, T];

const UPRIGHT = { x: (1080 - (607 * 4) / 3) / 2, width: (607 * 4) / 3, height: 607 } as const;

/** The playfields (512 by 384 osu! pixels) of the left or upper play and of the other, and the crops. */
const PLAYFIELDS: Readonly<
  Record<FrameShape, { readonly rects: Halves<LayoutRect>; readonly crops: Halves<Crop> }>
> = {
  horizontal: {
    rects: [
      { x: 96, y: 234, width: 768, height: 576 },
      { x: 1056, y: 234, width: 768, height: 576 },
    ],
    crops: [
      [0, 0, 0.5, 0],
      [0.5, 0, 0, 0],
    ],
  },
  vertical: {
    rects: [
      { ...UPRIGHT, y: 291.7 },
      { ...UPRIGHT, y: 1030.7 },
    ],
    // They meet between the two bars of the comparison.
    crops: [
      [0, 0, 0, 1 - 964.7 / 1920],
      [0, 964.7 / 1920, 0, 0],
    ],
  },
};

/** How far below the upper play's its player and its figures stand, in a vertical video. */
const LOWER = { playerInfo: 1484.7, accuracy: 1391.7 } as const;

function styleIdOf(type: PairType, look: LookId, shape: PairShape): string {
  const name = type === 'comparison' ? look : `${look}-pair`;
  return `builtin:${type}.${name}${shape === 'vertical' ? '-vertical' : ''}`;
}

/** Where the style of the left or upper play stands. */
function boxOf(type: PairType, look: LookId, shape: PairShape): LayoutRect {
  const id = styleIdOf(type, look, shape);
  const { box, place } = BUILTIN_PACKS.find(({ manifest }) => manifest.id === id)!.manifest;
  return { x: place!.x, y: place!.y, width: box.width, height: box.height };
}

function secondBox(type: keyof typeof LOWER, look: LookId, shape: PairShape): LayoutRect {
  const box = boxOf(type, look, shape);
  return shape === 'vertical'
    ? { ...box, y: box.y + LOWER[type] }
    : { ...box, x: REFERENCE_FRAMES.horizontal.width - box.x - box.width };
}

function arranged(
  type: PairType,
  styleId: string,
  play: PlayNumber | null,
  rect: LayoutRect,
  options: OptionValues = {},
): ArrangedElement {
  const defaults = defaultOptions(BUILTIN_STYLES.get(styleId)!.options);
  const given = Object.entries(options).filter(([key]) => key in defaults);
  return {
    type,
    styleId,
    options: { ...defaults, ...Object.fromEntries(given) },
    play,
    rect: { ...rect },
  };
}

/**
 * Whether the spins a minute of a spinner are drawn, which skins have below the playfield: where
 * two plays stand one above the other their own figures are there.
 */
export function showsSpinRate(timeline: Readonly<Pick<EditTimeline, 'shape' | 'others'>>): boolean {
  return timeline.others === undefined || shapeOf(timeline) !== 'vertical';
}

/**
 * Two plays in a video of `shape` in the styles of `look`, `left` on its left side (above in a
 * vertical video): each keeps to its half of the picture.
 */
export function arrangeTwoPlays(
  shape: FrameShape,
  left: PlayNumber = 1,
  look: LookId = 'arc',
): TwoPlaysArrangement {
  const plays: Halves<PlayNumber> = left === 1 ? [1, 2] : [2, 1];
  const { rects, crops } = PLAYFIELDS[shape];
  const element = (
    type: PairType,
    play: PlayNumber | null,
    rect: LayoutRect,
    options?: OptionValues,
  ): ArrangedElement => arranged(type, styleIdOf(type, look, shape), play, rect, options);
  const ofBoth = (type: keyof typeof LOWER): ArrangedElement[] => [
    element(type, plays[0], boxOf(type, look, shape)),
    element(type, plays[1], secondBox(type, look, shape), { side: 'right' }),
  ];
  return {
    playfields: ([0, 1] as const).map((half) => ({
      play: plays[half],
      rect: { ...rects[half] },
      crop: [...crops[half]],
    })),
    elements: [
      element(
        'comparison',
        null,
        boxOf('comparison', look, shape),
        left === 1 ? {} : { [LEFT_PLAY_KEY]: SECOND_PLAY },
      ),
      element('mapInfo', 1, boxOf('mapInfo', look, shape)),
      ...ofBoth('playerInfo'),
      ...ofBoth('accuracy'),
    ],
  };
}
