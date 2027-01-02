/** The hair behind the head and the lock that falls over her left shoulder. */

import { loop } from '../drawing/points.ts';
import type { Point } from '../drawing/points.ts';
import { fill } from '../drawing/tree.ts';
import type { Drawing } from '../drawing/tree.ts';
import { lock, lockWidth } from './hair-lock.ts';
import type { LockLook } from './hair-lock.ts';
import { HAIR, INSIDE } from './tones.ts';

const width = (most: number) => lockWidth(most, 0.7, 0.45, 0.8);

/** Hair of the other colour behind the neck, seen under the bob. */
const BEHIND_NECK: readonly Point[] = [
  [420, 520],
  [370, 760],
  [384, 850],
  [440, 905],
  [560, 915],
  [690, 915],
  [820, 915],
  [946, 905],
  [1006, 850],
  [1020, 760],
  [980, 520],
  [700, 420],
];

const UNDER_HEAD: readonly Point[] = [
  [470, 760],
  [476, 890],
  [580, 905],
  [690, 905],
  [800, 905],
  [906, 890],
  [926, 760],
];

/** The short locks behind the neck: where each starts and ends, its width, its shaded side. */
const NECK_LOCKS: readonly [root: number, tip: Point, LockLook['shaded'], width: number][] = [
  [610, [590, 962], 'left', 88],
  [778, [800, 958], 'right', 88],
  [540, [508, 990], 'left', 84],
  [850, [884, 984], 'right', 84],
];

/** The locks that end on the shoulders, the outer ones first. */
const SHOULDER_LOCKS: readonly {
  readonly along: readonly Point[];
  readonly width: number;
  readonly shaded: LockLook['shaded'];
  readonly hair: number;
}[] = [
  {
    along: [
      [960, 640],
      [1010, 800],
      [1000, 900],
      [1030, 970],
      [1088, 1010],
    ],
    width: 96,
    shaded: 'right',
    hair: 0,
  },
  {
    along: [
      [400, 640],
      [360, 800],
      [372, 900],
      [340, 980],
      [286, 1016],
    ],
    width: 88,
    shaded: 'left',
    hair: 0,
  },
  {
    along: [
      [930, 700],
      [960, 860],
      [930, 960],
      [950, 1030],
    ],
    width: 84,
    shaded: 'right',
    hair: 0.2,
  },
  {
    along: [
      [440, 700],
      [420, 860],
      [446, 960],
      [420, 1034],
    ],
    width: 76,
    shaded: 'left',
    hair: -0.2,
  },
];

export function hairBack(): Drawing[] {
  const outer = { line: 5.4, shade: 0.55, hairs: [[0, 0.4, 0.9]] } as const;
  const inNeck = { ...INSIDE, base: INSIDE.shade, shade: INSIDE.deep };
  return [
    ...lock(
      [
        [930, 470],
        [1022, 640],
        [1034, 780],
        [1050, 870],
        [1112, 930],
      ],
      width(118),
      HAIR,
      { ...outer, shaded: 'right' },
    ),
    ...lock(
      [
        [440, 470],
        [350, 640],
        [340, 780],
        [318, 870],
        [254, 924],
      ],
      width(106),
      HAIR,
      { ...outer, shaded: 'left' },
    ),
    fill(loop(BEHIND_NECK), INSIDE.shade),
    fill(loop(UNDER_HEAD), INSIDE.deep),
    ...NECK_LOCKS.flatMap(([root, tip, shaded, most]) =>
      lock([[root, 800], [(root * 2 + tip[0]) / 3, 890], tip], width(most), inNeck, {
        shaded,
        line: 4.4,
        shade: 0.5,
        root: 0.3,
      }),
    ),
    ...SHOULDER_LOCKS.flatMap(({ along, width: most, shaded, hair }) =>
      lock(along, width(most), INSIDE, {
        shaded,
        line: 5,
        shade: 0.5,
        root: 0.3,
        hairs: [[hair, 0.4, 0.9]],
      }),
    ),
  ];
}

/** The side hair that hangs over her left shoulder, its ends in the other colour. */
export function hairFall(): Drawing[] {
  const falling = (most: number) => lockWidth(most, 0.7, 0.4, 0.8);
  const look = { shaded: 'right', line: 4.4, shade: 0.5, root: 0.3 } as const;
  return [
    ...lock(
      [
        [950, 740],
        [968, 880],
        [930, 990],
        [884, 1072],
      ],
      falling(78),
      INSIDE,
      { ...look, hairs: [[0.1, 0.35, 0.9]] },
    ),
    ...lock(
      [
        [964, 700],
        [992, 850],
        [968, 950],
        [930, 1020],
      ],
      falling(62),
      HAIR,
      look,
    ),
  ];
}
