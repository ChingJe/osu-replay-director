/**
 * Paths made of sub-movements, the way a hand moves while it waits: each a
 * smooth minimum-jerk move from rest to rest, whose duration grows with its
 * size as measured on players, possibly curving a little to one side, and
 * possibly starting before the one before has quite ended (the moves then
 * add up, so the speed stays smooth). The velocity the cursor had when the
 * wait began carries it on a little first.
 *
 * Measured on players' waits (sub-movements cut where the speed falls
 * below 0.08 px/ms, 60 Hz): a move of 15 px takes about 67 ms (median), 30
 * px 133 ms, 60 px 200 ms, 120 px 317 ms, 240 px 400 ms and 500 px about
 * 470 ms, the quartiles about a third shorter and longer; their path is
 * 1.02 to 1.05 times their length.
 */

import { minimumJerk, table } from './interpolate.ts';
import { add, len, mul, sub } from './geometry.ts';
import type { Vec } from './types.ts';

/** Players' median duration (real ms) of a sub-movement by its length (px). */
const DURATION: readonly [number, number][] = [
  [5, 40],
  [15, 70],
  [30, 125],
  [60, 195],
  [120, 300],
  [240, 400],
  [500, 480],
  [1000, 560],
];

/** The median duration (real ms) of a sub-movement `distance` px long. */
export function moveTime(distance: number): number {
  return table(DURATION, distance);
}

/** One sub-movement: from `t0` (real ms) for `dur`, to `to`, bowing by `bend` of its length (signed, to its left). */
export interface SubMove {
  readonly t0: number;
  readonly dur: number;
  readonly to: Vec;
  readonly bend: number;
}

/**
 * The velocity the cursor had when the wait began carries it on as far as
 * it would go in `CARRY_MS` real ms, dying away smoothly over three times
 * that (players settle about 33 ms after a hit, median), and at most
 * `carryMost` px.
 */
const CARRY_MS = 45;

/**
 * The fastest (px per real ms, at the peak) a sub-movement of a length (px)
 * goes: players' 90th percentile for that length.
 */
const FASTEST: readonly [number, number][] = [
  [15, 0.36],
  [30, 0.54],
  [60, 0.85],
  [120, 1.35],
  [240, 2.2],
  [500, 4],
];
/** A minimum-jerk move's peak speed over its mean speed. */
const PEAK_OVER_MEAN = 1.875;

/**
 * How long (real ms) a sub-movement `distance` px long takes: players'
 * median times `factor`, but never so short that it would be faster than
 * players' moves of that length.
 */
export function subMoveTime(distance: number, factor: number): number {
  return Math.max(
    moveTime(distance) * factor,
    (PEAK_OVER_MEAN * distance) / table(FASTEST, distance),
  );
}

/**
 * The path from `p0` (moving at `v0`, px per real ms) through the
 * sub-movements `moves` (in order of start), as a function of real ms since
 * the start. The velocity at the start dies away (see `CARRY_MS`), the first
 * move taking up what it carries the cursor on (so the first move still
 * ends at its spot).
 */
export function subMovePath(
  p0: Vec,
  v0: Vec,
  moves: readonly SubMove[],
  carryMost = Number.POSITIVE_INFINITY,
): (s: number) => Vec {
  // A fast hit carries on no further than `carryMost` px, slowing down sooner.
  const speed = len(v0);
  const lasts = speed > 0 ? Math.min(CARRY_MS, carryMost / speed) : CARRY_MS;
  const carried = mul(v0, lasts);
  const carryEnd = 3 * lasts;
  const parts = moves.map((m, k) => {
    const from = k === 0 ? add(p0, carried) : moves[k - 1]!.to;
    const d = sub(m.to, from);
    const D = len(d);
    const normal: Vec = D > 1e-9 ? [-d[1] / D, d[0] / D] : [0, 0];
    return { ...m, d, side: mul(normal, m.bend * D) };
  });
  return (s) => {
    const c = Math.max(0, 1 - Math.max(0, s) / carryEnd);
    let p = add(p0, mul(carried, 1 - c * c * c));
    for (const m of parts) {
      if (s <= m.t0 || m.dur <= 0) continue;
      const u = Math.min(1, (s - m.t0) / m.dur);
      const bump = 16 * u * u * (1 - u) * (1 - u);
      p = add(add(p, mul(m.d, minimumJerk(u))), mul(m.side, bump));
    }
    return p;
  };
}
