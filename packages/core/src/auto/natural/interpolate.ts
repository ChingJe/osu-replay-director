/** Piecewise-linear tables of the natural cursor's measured values. */

import { lerp } from '../../math.ts';

/**
 * The value at `x` of a table of `[x, y]` points sorted by `x`: linear
 * between points, the end values beyond them.
 */
export function table(points: readonly (readonly [number, number])[], x: number): number {
  if (x <= points[0]![0]) return points[0]![1];
  for (let k = 1; k < points.length; k++) {
    const [x1, y1] = points[k]!;
    const [x0, y0] = points[k - 1]!;
    if (x <= x1) return lerp(y0, y1, (x - x0) / (x1 - x0));
  }
  return points[points.length - 1]![1];
}
