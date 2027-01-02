/** The hair before the face: the crown, the fringe, the two side locks and the brows through it. */

import { curve, lerp, loop, randomFrom } from '../drawing/points.ts';
import type { Point } from '../drawing/points.ts';
import { leaf, penCurve, penLine } from '../drawing/lines.ts';
import { moved } from '../drawing/matrix.ts';
import { cutTo, fill, group } from '../drawing/tree.ts';
import type { Drawing } from '../drawing/tree.ts';
import { LOWER_EDGE, fringe } from './fringe.ts';
import { lock, lockWidth } from './hair-lock.ts';
import { GAZE, MIDDLE, mirrored, onHead } from './head.ts';
import { HAIR } from './tones.ts';

/** Over the crown from her left temple to the right one. */
const CROWN: readonly Point[] = curve(
  [
    onHead(86, 80),
    [1006, 640],
    [1016, 520],
    [978, 396],
    [890, 292],
    [774, 240],
    [664, 230],
    [546, 252],
    [440, 322],
    [376, 424],
    [354, 540],
    [364, 650],
    onHead(-86, 80),
  ],
  8,
);

const CROWN_SHADE: readonly Point[] = [
  [340, 700],
  [500, 610],
  [700, 650],
  [880, 600],
  [1040, 560],
  [1040, 800],
  [340, 800],
];

const FAR_SIDE_SHADE: readonly Point[] = [
  [1040, 360],
  [1050, 800],
  [950, 800],
  [958, 640],
  [975, 520],
  [960, 420],
  [980, 360],
];

/** Hairs and shadows on the crown: the longitude, and from and to how far from the top. */
const CROWN_HAIRS: readonly (readonly [number, number, number])[] = [
  [-70, 6, 34],
  [-42, 8, 40],
  [-30, 5, 24],
  [4, 10, 36],
  [44, 8, 38],
  [70, 6, 40],
  [110, 6, 26],
];
const CROWN_SHADOWS: readonly (readonly [number, number, number, width: number])[] = [
  [-52, 12, 40, 12],
  [-10, 10, 28, 12],
  [36, 12, 30, 9],
  [70, 14, 48, 16],
  [100, 16, 60, 26],
  [-72, 14, 52, 15],
  [-34, 16, 46, 10],
  [16, 18, 42, 10],
  [52, 18, 46, 12],
];

const downFromCrown = (longitude: number, from: number, to: number, sway: number): Point[] =>
  Array.from({ length: 10 }, (_, i) =>
    onHead(longitude + sway * Math.sin((i / 9) * Math.PI), lerp(from, to, i / 9)),
  );

/** Two short hairs that stand up at the parting. */
const cowlick = (): Drawing[] => [
  ...lock(
    [
      [676, 252],
      [640, 190],
      [580, 176],
      [540, 204],
    ],
    lockWidth(24, 0.9, 0.2, 0.9),
    HAIR,
    { shaded: 'left', line: 4.6 },
  ),
  ...lock(
    [
      [690, 250],
      [700, 200],
      [738, 178],
    ],
    lockWidth(15, 0.9, 0.2, 0.9),
    HAIR,
    { shaded: 'right', line: 4 },
  ),
];

function crown(): Drawing[] {
  const cap = [...LOWER_EDGE, ...CROWN];
  const { drawing, outlines } = fringe(cap, randomFrom(9));
  const hairLook = { start: 0.3, end: 0.6, startTip: 0, endTip: 0 };
  return [
    fill(cap, HAIR.base),
    cutTo(cap, [fill(loop(CROWN_SHADE), HAIR.shade)]),
    ...drawing,
    group([fill(loop(FAR_SIDE_SHADE), HAIR.shade)], { inside: outlines }),
    fill(
      penLine(CROWN.slice(4, -3), 6.4, { start: 0.12, end: 0.12, startTip: 0.2, endTip: 0.3 }),
      HAIR.line,
    ),
    ...CROWN_HAIRS.map(([longitude, from, to]) =>
      fill(penLine(curve(downFromCrown(longitude, from, to, 4), 6), 3.4, hairLook), HAIR.line),
    ),
    ...CROWN_SHADOWS.map(([longitude, from, to, width]) =>
      cutTo(cap, [fill(leaf(downFromCrown(longitude, from, to, 5), width, 0.3), HAIR.shade)]),
    ),
    ...cowlick(),
  ];
}

function sideLocks(): Drawing[] {
  const width = (most: number) => lockWidth(most, 0.6, 0.45, 0.8);
  return [
    ...lock(
      [
        [930, 560],
        [990, 700],
        [996, 800],
        [960, 890],
        [880, 940],
      ],
      width(104),
      HAIR,
      {
        shaded: 'right',
        line: 5.2,
        shade: 0.55,
        hairs: [
          [-0.3, 0.35, 0.8],
          [0.2, 0.45, 0.9],
        ],
      },
    ),
    ...lock(
      [
        [920, 600],
        [946, 730],
        [930, 820],
        [900, 868],
      ],
      width(44),
      HAIR,
      { shaded: 'right', line: 4.4, shade: 0.5 },
    ),
    ...lock(
      [
        [430, 560],
        [382, 700],
        [388, 800],
        [428, 884],
        [492, 926],
      ],
      width(84),
      HAIR,
      { shaded: 'left', line: 5.2, shade: 0.5, hairs: [[0.25, 0.35, 0.85]] },
    ),
    ...lock(
      [
        [436, 600],
        [412, 730],
        [430, 800],
        [452, 838],
      ],
      width(32),
      HAIR,
      { shaded: 'left', line: 4 },
    ),
  ];
}

function brows(): Drawing {
  const brow: Point[] = [
    [MIDDLE + 74, 676],
    [MIDDLE + 128, 652],
    [MIDDLE + 178, 654],
  ];
  const raised = brow.map(([x, y]): Point => [x, y - 5]);
  const drawn = [mirrored(brow), raised].map((each) =>
    fill(penCurve(each, 8, { start: 0.3, end: 0.5 }), HAIR.line),
  );
  return group(drawn, { move: moved(GAZE, 0), opacity: 0.5 });
}

export const hairFront = (): Drawing[] => [...sideLocks(), ...crown(), brows()];
