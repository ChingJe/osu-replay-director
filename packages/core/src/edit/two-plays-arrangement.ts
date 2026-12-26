import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { PAIR_BOXES } from '../style-packs/builtin/sets/pair/geometry.ts';
import type { PairShape, PairType } from '../style-packs/builtin/sets/pair/geometry.ts';
import { LEFT_PLAY_KEY, SECOND_PLAY } from '../styles/comparison-option.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { FrameShape, LayoutRect } from '../styles/reference-frame.ts';
import type { Crop, ElementClipType } from './edit-timeline.ts';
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

function secondBox(type: keyof typeof LOWER, shape: PairShape): LayoutRect {
  const box = PAIR_BOXES[shape][type];
  return shape === 'vertical'
    ? { ...box, y: box.y + LOWER[type] }
    : { ...box, x: REFERENCE_FRAMES.horizontal.width - box.x - box.width };
}

function arranged(
  type: PairType,
  shape: FrameShape,
  play: PlayNumber | null,
  rect: LayoutRect,
  options: OptionValues = {},
): ArrangedElement {
  const name = type === 'comparison' ? 'arc' : 'arc-pair';
  const styleId = `builtin:${type}.${name}${shape === 'vertical' ? '-vertical' : ''}`;
  const defaults = defaultOptions(BUILTIN_STYLES.get(styleId)!.options);
  return { type, styleId, options: { ...defaults, ...options }, play, rect: { ...rect } };
}

/**
 * Two plays in a video of `shape`, `left` on its left side (above in a vertical video): each keeps
 * to its half of the picture.
 */
export function arrangeTwoPlays(shape: FrameShape, left: PlayNumber = 1): TwoPlaysArrangement {
  const plays: Halves<PlayNumber> = left === 1 ? [1, 2] : [2, 1];
  const { rects, crops } = PLAYFIELDS[shape];
  const onRight: OptionValues = shape === 'horizontal' ? { side: 'right' } : {};
  const ofBoth = (type: keyof typeof LOWER): ArrangedElement[] => [
    arranged(type, shape, plays[0], PAIR_BOXES[shape][type]),
    arranged(type, shape, plays[1], secondBox(type, shape), onRight),
  ];
  return {
    playfields: ([0, 1] as const).map((half) => ({
      play: plays[half],
      rect: { ...rects[half] },
      crop: [...crops[half]],
    })),
    elements: [
      arranged(
        'comparison',
        shape,
        null,
        PAIR_BOXES[shape].comparison,
        left === 1 ? {} : { [LEFT_PLAY_KEY]: SECOND_PLAY },
      ),
      arranged('mapInfo', shape, 1, PAIR_BOXES[shape].mapInfo),
      ...ofBoth('playerInfo'),
      ...ofBoth('accuracy'),
    ],
  };
}
