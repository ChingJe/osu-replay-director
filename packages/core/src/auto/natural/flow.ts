/**
 * The natural cursor's velocity where it presses a circle or slider head.
 *
 * Measured on top players: the speed at the hit as a share of the mean
 * speed the moves in and out need is 0.92 to 0.96 in streams (under 100 ms
 * between hits), 0.34 at 100 to 125 ms, 0.24 at 150 to 200 ms and 0.13 from
 * 250 ms on, and the cursor comes to a stop on notes 400 ms or more apart.
 * Straight on it carries much more (0.76 at 0 to 30 degrees for 100 to
 * 250 ms) than turning back (0.21 beyond 150 degrees); the spread is wide
 * (quartiles about half and one and a half times the median). At the hit
 * the direction has turned about half way from the way in to the way out
 * in streams, 0.8 of the way on jumps of 125 to 200 ms, and 0.63 on slower
 * ones. (The shares are set a little higher for streams here: the moves
 * between close hits run straighter than the velocities at their ends,
 * see `gaps.ts`.)
 */

import { clamp, lerp } from '../../math.ts';
import { table } from './interpolate.ts';
import { len, mul, rotate, unit, angleBetween } from './geometry.ts';
import { P_FLOW, gauss } from './random.ts';
import type { Vec } from './types.ts';

/** Speed share by the mean gap (real ms) to the neighbours. */
const SHARE: readonly [number, number][] = [
  [80, 1.15],
  [95, 1.05],
  [115, 0.3],
  [175, 0.24],
  [300, 0.13],
  [400, 0.08],
  [500, 0.02],
];
/** Factor by the turn (degrees), for gaps of 100 ms and more. */
const TURN_FACTOR: readonly [number, number][] = [
  [15, 2.1],
  [45, 1.7],
  [75, 1.27],
  [105, 1.1],
  [135, 0.86],
  [165, 0.73],
];
/** Factor by the turn (degrees) in streams. */
const STREAM_TURN_FACTOR: readonly [number, number][] = [
  [60, 1],
  [180, 0.55],
];
/** How far the direction has turned at the hit, by the mean gap (real ms). */
const TURNED: readonly [number, number][] = [
  [110, 0.62],
  [150, 0.75],
  [200, 0.75],
  [260, 0.63],
];

/** A move into or out of a hit: its displacement (px) and duration (beatmap ms). */
export interface Leg {
  readonly d: Vec;
  readonly dt: number;
}

/**
 * Velocity (px per beatmap ms) at a hit between the move in and the move
 * out (either may be missing). `key` keys the randomness (the object's
 * beatmap index).
 */
export function hitVelocity(
  legIn: Leg | null,
  legOut: Leg | null,
  rate: number,
  seed: number,
  key: number,
): Vec {
  const speed = (leg: Leg | null): number => (leg && leg.dt > 0 ? len(leg.d) / leg.dt : 0);
  const legs = [legIn, legOut].filter((leg): leg is Leg => leg !== null && leg.dt > 0);
  if (legs.length === 0) return [0, 0];
  const gap = legs.reduce((sum, leg) => sum + leg.dt, 0) / legs.length / rate;
  const uIn = legIn ? unit(legIn.d) : ([0, 0] as Vec);
  const uOut = legOut ? unit(legOut.d) : ([0, 0] as Vec);
  let share = table(SHARE, gap);
  let direction: Vec;
  if (len(uIn) > 0 && len(uOut) > 0) {
    const turn = angleBetween(uIn, uOut);
    const degrees = (Math.abs(turn) * 180) / Math.PI;
    const streamFactor = table(STREAM_TURN_FACTOR, degrees);
    const jumpFactor = table(TURN_FACTOR, degrees);
    share *= lerp(streamFactor, jumpFactor, clamp((gap - 90) / 20, 0, 1));
    direction = rotate(uIn, turn * table(TURNED, gap));
  } else {
    direction = len(uIn) > 0 ? uIn : uOut;
    share *= 0.5;
  }
  const mean = legs.reduce((sum, leg) => sum + speed(leg), 0) / legs.length;
  const spread = clamp(Math.exp(0.55 * gauss(seed, key, P_FLOW)), 0.4, 2.2);
  const magnitude = Math.min(share * spread * mean, 1.1 * Math.max(speed(legIn), speed(legOut)));
  return mul(direction, magnitude);
}
