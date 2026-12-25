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

/** The minimum-jerk layout preset: 0 to 1 over `x` from 0 to 1, with zero speed and acceleration at both ends. */
export function minimumJerk(x: number): number {
  const v = Math.min(1, Math.max(0, x));
  return v * v * v * (10 - 15 * v + 6 * v * v);
}
