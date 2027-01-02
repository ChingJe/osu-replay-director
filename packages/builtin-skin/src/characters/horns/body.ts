/** Her body with no arms: the neck, the open jacket over the shirt, the collar and the choker. */

import { corner, loop, squircle } from '../drawing/points.ts';
import type { Knot, Point } from '../drawing/points.ts';
import { border, penCurve, penLine, ribbon } from '../drawing/lines.ts';
import { cutTo, fill, fillAll, group } from '../drawing/tree.ts';
import type { Drawing } from '../drawing/tree.ts';
import type { Matrix } from '../drawing/matrix.ts';
import { INSIDE, JACKET, SHIRT, SKIN } from './tones.ts';

/** The middle of her chest, left of the drawing's. */
const CHEST = 668;
const HEM = 1152;
/**
 * How she sits: the body is drawn upright and laid along the desk, whose back edge goes down to
 * the right and whose depth goes to the front left.
 */
const SEATED: Matrix = [1, 0.196, -0.16, 1, 160, -134.9];
const LINE = 4;

const at = (x: number, y: number): Point => [CHEST + x, y];
const turnAt = (x: number, y: number): Knot => corner(CHEST + x, y);

const COAT: readonly Knot[] = [
  corner(640, 1000),
  [612, 1016],
  [578, 1030],
  [552, 1052],
  [556, 1092],
  [584, 1122],
  [592, HEM - 8],
  corner(606, HEM),
  [690, HEM + 5],
  corner(776, HEM),
  [788, HEM - 8],
  [796, 1122],
  [824, 1092],
  [828, 1052],
  [802, 1030],
  [768, 1016],
  corner(738, 1000),
];

const NECK: readonly Point[] = [
  [648, 930],
  [648, 1000],
  [626, 1030],
  [744, 1030],
  [718, 1000],
  [718, 930],
];

/** The dark of the jacket, under the arms. */
const COAT_SHADES: readonly (readonly Point[])[] = [
  [
    [796, 1040],
    [776, 1090],
    [768, 1170],
    [850, 1180],
    [850, 1030],
  ],
  [
    [560, 1090],
    [588, 1112],
    [604, 1170],
    [560, 1180],
  ],
];

function shirt(): Drawing[] {
  const front = [
    at(-34, 1000),
    at(-30, 1060),
    at(-42, 1190),
    at(46, 1190),
    at(52, 1060),
    at(44, 1000),
  ];
  const underCollar = [
    at(-50, 990),
    at(4, 1032),
    at(60, 990),
    at(66, 1050),
    at(8, 1064),
    at(-46, 1048),
  ];
  const farSide = [at(24, 1050), at(58, 1040), at(60, 1200), at(14, 1200)];
  const placket = [at(2, 1050), at(-1, 1096), at(-9, 1170)];
  return [
    fill(front, SHIRT.base),
    fill(loop(underCollar), SHIRT.shade),
    fill(loop(farSide), SHIRT.shade),
    fill(penCurve(placket, 3, { start: 0.1, end: 0.1 }), SHIRT.line),
    ...[at(0, 1080), at(-4, 1118)].map((button) => fill(squircle(button, [4.6, 4], 2), SHIRT.line)),
  ];
}

/** The lining that shows along both sides of the open jacket. */
function facings(): Drawing[] {
  const even = { start: 0, end: 0 };
  return [
    { xs: [-38, -34, -48], width: 17 },
    { xs: [48, 56, 48], width: 21 },
  ].flatMap(({ xs, width }) => {
    const band = ribbon([at(xs[0]!, 992), at(xs[1]!, 1060), at(xs[2]!, 1180)], () => width);
    return [
      fill(band.outline, INSIDE.base),
      fill(penLine(band.left, 3, even), JACKET.line),
      fill(penLine(band.right, 3, even), JACKET.line),
    ];
  });
}

const COLLAR: readonly (readonly Knot[])[] = [
  [
    turnAt(-32, 996),
    at(-56, 1012),
    turnAt(-44, 1052),
    at(-22, 1046),
    turnAt(2, 1028),
    at(-14, 1012),
  ],
  [turnAt(40, 996), at(66, 1014), turnAt(56, 1056), at(30, 1048), turnAt(6, 1028), at(22, 1012)],
];

function collar(): Drawing[] {
  const look = { start: 0.03, end: 0.03, startTip: 0.7, endTip: 0.7 };
  return COLLAR.flatMap((side) => {
    const outline = loop(side, 5);
    return [
      fill(outline, SHIRT.base),
      fill(penLine([...outline, outline[0]!], 3.6, look), SHIRT.line),
    ];
  });
}

function choker(): Drawing[] {
  const band = [at(-20, 984), at(-10, 992), at(6, 996), at(28, 992), at(49, 981)];
  const buckle = [turnAt(-3, 1006), turnAt(11, 1006), at(12, 1017), at(4, 1028), at(-5, 1017)];
  const edge = [at(-3, 1006), at(-5, 1017), at(4, 1028), at(12, 1017), at(11, 1006)];
  const look = { start: 0.1, end: 0.1, startTip: 0.7, endTip: 0.7 };
  return [
    fill(ribbon(band, () => 17).outline, SHIRT.choker),
    fill(loop(buckle), SHIRT.buckle),
    fill(penCurve(edge, 3, look), SHIRT.line),
  ];
}

export function body(): Drawing[] {
  const coat = loop(COAT);
  return [
    group(
      [
        fill(loop(NECK), SKIN.shade),
        fillAll([coat, ...border(coat, LINE * 2)], JACKET.line),
        cutTo(coat, [
          fill(coat, JACKET.base),
          ...COAT_SHADES.map((each) => fill(loop(each), JACKET.shade)),
          ...shirt(),
          ...facings(),
        ]),
        ...collar(),
        ...choker(),
      ],
      { move: SEATED },
    ),
  ];
}
