/** Her face with no eyes: the skin, the blush, the shadow of the fringe, the nose and the mouth. */

import { loop } from '../drawing/points.ts';
import type { Knot, Point } from '../drawing/points.ts';
import { corner } from '../drawing/points.ts';
import { penCurve } from '../drawing/lines.ts';
import { moved } from '../drawing/matrix.ts';
import { cutTo, fill, group, solid } from '../drawing/tree.ts';
import type { Drawing } from '../drawing/tree.ts';
import { fringeShadow } from './fringe.ts';
import { FACE, GAZE, JAW, MIDDLE } from './head.ts';
import { SKIN } from './tones.ts';

const at = (x: number, y: number): Point => [MIDDLE + x, y];
const turnAt = (x: number, y: number): Knot => corner(MIDDLE + x, y);

function blush(side: -1 | 1): Drawing[] {
  const centre = at(side * 168, 838);
  const [left, right] = [centre[0] - 90, centre[0] + 90];
  const ROUND: Point[] = [
    [left, 780],
    [right, 780],
    [right, 900],
    [left, 900],
  ];
  const stops = [
    { at: 0, tone: solid('#f08a94'), alpha: 0.5 },
    { at: 0.6, tone: solid('#f29aa0'), alpha: 0.22 },
    { at: 1, tone: solid('#f5acaf'), alpha: 0 },
  ];
  const dashes = [-18, 0, 18].map((x) => {
    const middle = centre[0] + x;
    const slant = side * x * 0.2;
    const dash: Point[] = [
      [middle + 4, 830 - slant],
      [middle - 5, 847 - slant],
    ];
    return fill(penCurve(dash, 3.2, { start: 0.4, end: 0.4 }), solid('#d8627a'));
  });
  return [fill(ROUND, { centre, radii: [66, 34], stops }), ...dashes];
}

const LIP = solid('#5e2038');
const MOUTH: readonly Knot[] = [
  turnAt(-36, 846),
  at(-16, 852),
  at(0, 848),
  at(18, 851),
  turnAt(38, 842),
  at(28, 864),
  at(4, 876),
  at(-20, 868),
];

/** A quarter as wide as the eyes are apart, its left corner a little up over one small fang. */
function mouth(): Drawing[] {
  const tongue = loop([at(-24, 880), at(-4, 865), at(24, 866), at(22, 884)]);
  const outline = loop(MOUTH, 4);
  const upper = [at(-41, 843), at(-16, 852), at(0, 848), at(18, 851), at(43, 838)];
  const lower = [at(37, 845), at(28, 864), at(4, 876), at(-20, 868), at(-35, 849)];
  return [
    cutTo(outline, [
      fill(outline, solid('#8e2f4b')),
      fill(tongue, solid('#e87d8b')),
      fill([at(11, 846), at(27, 845), at(20, 861)], solid('#fffdfb')),
    ]),
    fill(penCurve(upper, 5, { start: 0.2, end: 0.2, startTip: 0.3 }), LIP),
    fill(penCurve(lower, 3.4, { start: 0.2, end: 0.2 }), LIP),
  ];
}

export function face(): Drawing[] {
  const jawLook = { start: 0.3, end: 0.3, startTip: 0.1, endTip: 0.1 };
  return [
    cutTo(FACE, [
      fill(FACE, SKIN.base),
      group([...blush(-1), ...blush(1)], { move: moved(GAZE, 0) }),
    ]),
    fill(penCurve(JAW, 5, jawLook), SKIN.line),
    cutTo(FACE, [group([fringeShadow()], { move: moved(7, 19), opacity: 0.5 })]),
    group([fill(penCurve([at(2, 816), at(-3, 821)], 4), solid('#c0707b')), ...mouth()], {
      move: moved(GAZE, 0),
    }),
  ];
}
