/** Her two small horns. */

import { between } from '../drawing/points.ts';
import type { Point } from '../drawing/points.ts';
import { penCurve, penLine, ribbon } from '../drawing/lines.ts';
import { cutTo, fill, group } from '../drawing/tree.ts';
import type { Drawing } from '../drawing/tree.ts';
import { HORN } from './tones.ts';

function horn(along: readonly Point[], width: number, shaded: 'left' | 'right'): Drawing[] {
  const band = ribbon(along, (t) => width * (1 - t) ** 0.75 + 2);
  const count = band.middle.length;
  const edge = band[shaded];
  const shadow = [
    ...edge,
    ...edge.map((point, i) => between(point, band.middle[i]!, 0.9)).reverse(),
  ];
  const ENDS = { start: 0.05, end: 0.1, startTip: 0.7, endTip: 0.5 };
  const ridges = [0.2, 0.36, 0.52].map((t) => {
    const i = Math.round(count * t);
    const across = [band.left[i]!, band.middle[Math.min(count - 1, i + 2)]!, band.right[i]!];
    return fill(
      penCurve(across, 3.4, { start: 0.1, end: 0.6, startTip: 0.9, endTip: 0 }),
      HORN.line,
    );
  });
  const blend = {
    from: along[0]!,
    to: along.at(-1)!,
    stops: [
      { at: 0, tone: HORN.base },
      { at: 0.55, tone: HORN.base },
      { at: 0.85, tone: HORN.tip },
      { at: 1, tone: HORN.tip },
    ],
  };
  return [
    cutTo(band.outline, [
      fill(band.outline, blend),
      group([fill(shadow, HORN.shade)], { opacity: 0.8 }),
      ...ridges,
    ]),
    fill(penLine(band.left, 5, ENDS), HORN.line),
    fill(penLine(band.right, 5.4, ENDS), HORN.line),
  ];
}

export const horns = (): Drawing[] => [
  ...horn(
    [
      [496, 330],
      [452, 268],
      [430, 204],
      [452, 140],
    ],
    74,
    'left',
  ),
  ...horn(
    [
      [860, 318],
      [924, 262],
      [960, 196],
      [944, 120],
    ],
    82,
    'right',
  ),
];
