/** The random draws of one wait. */

import { P_WAIT, naturalRandom } from '../random.ts';

/** The draws of one wait, in a fixed order. */
export interface Draws {
  draw(): number;
  normal(): number;
  lognormal(median: number, sigma: number): number;
}

/**
 * Where a wait's normal draws start among its random numbers: uniform
 * draws take the numbers below, normal ones (two numbers each) those from
 * here on, so the two never share a number.
 */
const NORMALS_FROM = 500_000;

/**
 * The draws of the wait keyed `key` on its `stream` (a million random
 * numbers each), from `random`, the `k`-th random number of the wait.
 *
 * @internal Exported for its tests, which pass their own `random`.
 */
export function waitDraws(
  seed: number,
  key: number,
  stream: number,
  random: (k: number) => number = (k) => naturalRandom(seed, key, P_WAIT, k),
): Draws {
  const base = stream * 1_000_000;
  let uniforms = 0;
  let normals = 0;
  const normal = (): number => {
    const k = base + NORMALS_FROM + 2 * normals++;
    const u = Math.max(1e-9, random(k));
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random(k + 1));
  };
  return {
    draw: () => random(base + uniforms++),
    normal,
    lognormal: (median, sigma) => median * Math.exp(sigma * normal()),
  };
}
