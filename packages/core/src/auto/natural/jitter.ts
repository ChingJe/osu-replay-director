/**
 * The irregular wobble of a moving hand.
 *
 * Measured on top players' moves between hits (resampled at 60 Hz, the
 * residual from a smooth cubic fit of each move): the cursor wobbles
 * around a smooth path by an amount that grows with its speed, mostly
 * along the path (about 1.6 ms of motion, root mean square) and less
 * across it (0.6 to 0.9 ms on fast moves, relatively more on slow ones),
 * with about one change of turning direction per fast move and three on
 * slow ones. A cursor at rest only has the tremor.
 *
 * Here: independent normal values at knots in real time (25 ms apart
 * along the path, 40 ms across it), linear in between, scaled by the
 * path's speed (across, by a lower power of it). A function of the time
 * alone (per seed), so a part of a map computed alone matches the whole
 * map.
 */

import { clamp } from '../../math.ts';
import { add, len, mul, sub } from './geometry.ts';
import { P_JITTER, gauss } from './random.ts';
import type { Vec } from './types.ts';

/** Knot spacing (real ms) along the path. */
const KNOT_ALONG = 25;
/** Knot spacing (real ms) across it: slower, or a fast move would change its turning too often. */
const KNOT_ACROSS = 40;
/**
 * Spread at the knots along the path (real ms of motion) and across it (px
 * at 1 px per real ms); linear interpolation between independent knots
 * lowers the root mean square seen at random times.
 */
const ALONG = 3.6;
const ACROSS = 1.6;
/** The sideways wobble grows as this power of the speed (px per real ms). */
const ACROSS_POWER = 0.6;

/** How long (real ms) the wobble of a move fades in after leaving an object and out before a press. */
const FADE = 8;

/**
 * The wobble added to `path` at a time: only during the `moving` spans
 * (from leaving an object to the next press, in order), faded in and out
 * at their ends; presses and objects keep their exact paths.
 */
export function motionJitter(
  seed: number,
  rate: number,
  path: (time: number) => Vec,
  moving: readonly (readonly [number, number])[],
): (time: number) => Vec {
  const weight = movingWeight(moving, FADE * rate);
  /** Piecewise-linear noise with knots `spacing` real ms apart, from the `k`-th normal draw. */
  const noise = (time: number, spacing: number, k: 0 | 1): number => {
    const u = time / (spacing * rate);
    const j = Math.floor(u);
    const a = gauss(seed, j, P_JITTER, k);
    const b = gauss(seed, j + 1, P_JITTER, k);
    return a + (b - a) * (u - j);
  };
  return (time) => {
    const w = weight(time);
    if (w <= 0) return [0, 0];
    const h = 2 * rate;
    const v = mul(sub(path(time + h), path(time - h)), 1 / (2 * h));
    const speed = len(v);
    if (speed < 1e-6) return [0, 0];
    // px per real ms
    const real = speed * rate;
    const t: Vec = [v[0] / speed, v[1] / speed];
    const n: Vec = [-t[1], t[0]];
    const along = noise(time, KNOT_ALONG, 0);
    const across = noise(time, KNOT_ACROSS, 1);
    // Across, it grows more slowly than the speed: slow moves meander too.
    const sideways = ACROSS * real ** ACROSS_POWER;
    return mul(add(mul(t, along * ALONG * real), mul(n, across * sideways)), w);
  };
}

/**
 * 1 inside the moves between objects, 0 outside, faded in and out over
 * `fade` ms at their ends (the presses and objects keep their exact paths).
 */
function movingWeight(
  moving: readonly (readonly [number, number])[],
  fade: number,
): (time: number) => number {
  return (time) => {
    let lo = 0;
    let hi = moving.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (moving[mid]![0] <= time) lo = mid;
      else hi = mid - 1;
    }
    const span = moving[lo];
    if (!span || time <= span[0] || time >= span[1]) return 0;
    const ease = (x: number): number => {
      const v = clamp(x / fade, 0, 1);
      return v * v * (3 - 2 * v);
    };
    return ease(time - span[0]) * ease(span[1] - time);
  };
}
