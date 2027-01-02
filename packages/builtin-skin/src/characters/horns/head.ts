/** The head's measures, drawn upright: the style tilts it. */

import { loop, onBall } from '../drawing/points.ts';
import type { Point } from '../drawing/points.ts';

/** The middle of the face. */
export const MIDDLE = 690;
export const EYE_LINE = 754;
/** How far the features are off the middle: she looks towards the front of the desk. */
export const GAZE = -24;

/** From the chin up the right side, as the distance from the middle and the height. */
const HALF_FACE: readonly Point[] = [
  [0, 908],
  [60, 902],
  [122, 882],
  [180, 848],
  [224, 800],
  [246, 740],
  [250, 672],
  [244, 500],
];

const side = (half: readonly Point[], way: 1 | -1): Point[] =>
  half.map(([x, y]) => [MIDDLE + way * x, y]);

export const FACE: readonly Point[] = loop([
  ...side(HALF_FACE, 1),
  ...side(HALF_FACE.slice(1), -1).reverse(),
]);

/** From cheek to cheek round the chin. */
export const JAW: readonly Point[] = [
  ...side(HALF_FACE.slice(0, 7), -1).reverse(),
  ...side(HALF_FACE.slice(1, 7), 1),
];

export const mirrored = (points: readonly Point[]): Point[] =>
  points.map(([x, y]) => [2 * MIDDLE - x, y]);

/** Places on the skull: `longitude` from the middle of the face, `fromTop` from the crown. */
export const onHead = onBall([MIDDLE, 560], 330, 20);
