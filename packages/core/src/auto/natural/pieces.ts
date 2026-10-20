/**
 * Path pieces of the natural cursor: Hermite moves, and the small tremor
 * added to the whole path.
 */

import { clamp } from '../../math.ts';
import { add, capLength, len, mul, sub } from './geometry.ts';
import { P_TREMOR, naturalRandom } from './random.ts';
import type { Piece, State, Vec } from './types.ts';

const TAU = Math.PI * 2;

export interface MoveShape {
  /**
   * Shifts the fastest point of the move earlier: 0 keeps it in the middle,
   * 0.3 puts it at about 0.4 of the move (as measured on players).
   */
  readonly warp: number;
  /** Sideways bow at its peak, as a fraction of the distance (signed). */
  readonly bend: number;
  /** When (share of the time, 0.5 by default) the bow peaks. */
  readonly bendAt?: number;
  /** Largest end tangent (px): keeps fast ends from looping. */
  readonly tangentCap: number;
  /**
   * Share kept of the end tangents' parts across the move (1 by default):
   * below 1 the move runs straighter and turns at its ends.
   */
  readonly across?: number;
  /**
   * How close to the end the end tangent's part across the move acts (0 by
   * default, the plain Hermite move): with `p`, it is weighted by `u^p`, so
   * the move turns into its end late, with the same velocity there.
   */
  readonly turnNearEnd?: number;
  /** Likewise for the start tangent's part across the move, weighted by `(1 - u)^p`. */
  readonly turnNearStart?: number;
}

/**
 * A quintic Hermite move from `a` to `b` (zero acceleration at both ends),
 * with its time warped by `u + warp u (1 - u)` and bowed sideways.
 */
export function hermiteMove(a: State, b: State, shape: MoveShape): Piece {
  const h = b.t - a.t;
  const d = sub(b.p, a.p);
  const D = len(d);
  const normal: Vec = D > 1e-6 ? [-d[1] / D, d[0] / D] : [0, 0];
  const w = shape.warp;
  const straighten = (m: Vec): Vec => {
    const k = shape.across ?? 1;
    if (k === 1 || D < 1e-6) return m;
    const along = (m[0] * d[0] + m[1] * d[1]) / D;
    const side = m[0] * normal[0] + m[1] * normal[1];
    return [(d[0] / D) * along + normal[0] * side * k, (d[1] / D) * along + normal[1] * side * k];
  };
  const m0 = capLength(straighten(mul(a.v, h / (1 + w))), shape.tangentCap);
  const m1 = capLength(straighten(mul(b.v, h / (1 - w))), shape.tangentCap);
  const p = shape.turnNearEnd ?? 0;
  /** The end tangent's part across the move. */
  const side1 = mul(normal, m1[0] * normal[0] + m1[1] * normal[1]);
  const p0 = shape.turnNearStart ?? 0;
  const side0 = mul(normal, m0[0] * normal[0] + m0[1] * normal[1]);
  // The bow's profile u^ka (1 - u)^2, peaking (at 1) at `bendAt`.
  const peak = clamp(shape.bendAt ?? 0.5, 0.2, 0.8);
  const ka = (2 * peak) / (1 - peak);
  const scale = 1 / (peak ** ka * (1 - peak) ** 2);
  const at = (time: number): Vec => {
    if (!(h > 0)) return b.p;
    const u0 = clamp((time - a.t) / h, 0, 1);
    const u = u0 + w * u0 * (1 - u0);
    const u2 = u * u;
    const u3 = u2 * u;
    const u4 = u3 * u;
    const u5 = u4 * u;
    const h00 = 1 - 10 * u3 + 15 * u4 - 6 * u5;
    const h10 = u - 6 * u3 + 8 * u4 - 3 * u5;
    const h01 = 10 * u3 - 15 * u4 + 6 * u5;
    const h11 = -4 * u3 + 7 * u4 - 3 * u5;
    // By the time (not the warped progress).
    const bow = shape.bend * D * scale * u0 ** ka * (1 - u0) * (1 - u0);
    // The end tangent's part across weighted towards the end (none when p is 0).
    const late = p > 0 ? u ** p - 1 : 0;
    const early = p0 > 0 ? (1 - u) ** p0 - 1 : 0;
    return [
      h00 * a.p[0] +
        h10 * (m0[0] + early * side0[0]) +
        h01 * b.p[0] +
        h11 * (m1[0] + late * side1[0]) +
        normal[0] * bow,
      h00 * a.p[1] +
        h10 * (m0[1] + early * side0[1]) +
        h01 * b.p[1] +
        h11 * (m1[1] + late * side1[1]) +
        normal[1] * bow,
    ];
  };
  return { t0: a.t, t1: b.t, at };
}

/**
 * The hand's tremor over the whole path: about 1.3 px (both axes, root mean
 * square) at 3 to 7 Hz, as measured on players holding the cursor still.
 * A function of the time alone (per seed).
 */
export function tremor(seed: number, rate: number): (time: number) => Vec {
  const f = [0, 1, 2, 3, 4, 5].map((j) => (3 + 4 * naturalRandom(seed, j, P_TREMOR, 0)) / rate);
  const ph = [0, 1, 2, 3, 4, 5].map((j) => naturalRandom(seed, j, P_TREMOR, 1) * TAU);
  const slow = (0.21 + 0.2 * naturalRandom(seed, 6, P_TREMOR, 0)) / rate;
  const amplitude = 0.45;
  return (time) => {
    const s = time / 1000;
    const swell = 0.75 + 0.25 * Math.sin(TAU * slow * s + ph[0]!);
    let x = 0;
    let y = 0;
    for (let j = 0; j < 3; j++) {
      x += Math.sin(TAU * f[j]! * s + ph[j]!);
      y += Math.sin(TAU * f[j + 3]! * s + ph[j + 3]!);
    }
    return [x * amplitude * swell, y * amplitude * swell];
  };
}

/**
 * The tremor (`jitter`) as it is where the cursor stops dead: in the
 * `still` spans (beatmap ms) it stays as it was when the stop began, and
 * after one it comes back to its own course gradually, over `blend` ms (the
 * hand starts again from where it stopped).
 */
export function stillWhenStopped(
  still: readonly (readonly [number, number])[],
  jitter: (time: number) => Vec,
  blend: number,
): (time: number) => Vec {
  const spans = [...still].sort((a, b) => a[0] - b[0]);
  /** The offset after span `j` ended at its `frozen` value, at `time`. */
  const after = (j: number, frozen: Vec, time: number): Vec => {
    const end = spans[j]![1];
    if (time <= end) return frozen;
    if (time >= end + blend) return jitter(time);
    const u = (time - end) / blend;
    return add(frozen, mul(sub(jitter(time), frozen), u * u * (3 - 2 * u)));
  };
  // Each stop holds the offset shown when it began: still on its way back
  // from the stop before when that ended less than `blend` before.
  const frozen: Vec[] = [];
  spans.forEach(([start], j) => {
    frozen.push(j > 0 ? after(j - 1, frozen[j - 1]!, start) : jitter(start));
  });
  return (time) => {
    let lo = 0;
    let hi = spans.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (spans[mid]![0] <= time) lo = mid;
      else hi = mid - 1;
    }
    const span = spans[lo];
    if (!span || time < span[0]) return jitter(time);
    if (time <= span[1]) return frozen[lo]!;
    return after(lo, frozen[lo]!, time);
  };
}

/** The state of a piece at `time`: its position and a central-difference velocity. */
export function stateOf(piece: Piece, time: number): State {
  const e = 0.5;
  const a = piece.at(Math.max(piece.t0, time - e));
  const b = piece.at(Math.min(piece.t1, time + e));
  const dt = Math.min(piece.t1, time + e) - Math.max(piece.t0, time - e);
  return { t: time, p: piece.at(time), v: dt > 0 ? mul(sub(b, a), 1 / dt) : [0, 0] };
}
