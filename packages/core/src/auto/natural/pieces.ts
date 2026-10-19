/**
 * The kinds of path pieces of the natural cursor: Hermite moves, drifts
 * (slow moves towards a goal with a wander), and the small tremor added to
 * the whole path.
 */

import { clamp } from '../../math.ts';
import { add, capLength, len, mul, sub } from './geometry.ts';
import { P_TREMOR, P_WANDER, naturalRandom } from './random.ts';
import type { Piece, State, Vec } from './types.ts';

const TAU = Math.PI * 2;

export interface MoveShape {
  /**
   * Shifts the fastest point of the move earlier: 0 keeps it in the middle,
   * 0.3 puts it at about 0.4 of the move (as measured on players).
   */
  readonly warp: number;
  /** Sideways bow at the middle, as a fraction of the distance (signed). */
  readonly bend: number;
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
    // By the time (not the warped progress): the bow peaks mid-move.
    const bow = shape.bend * D * 16 * u0 * u0 * (1 - u0) * (1 - u0);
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
 * A slow, aimless wander: three sines per axis, `rms` px (both axes), 0.3 to
 * 1.2 real Hz, drawn from (seed, `key`, `purpose`).
 */
export function wander(
  seed: number,
  key: number,
  rms: number,
  rate: number,
  purpose = P_WANDER,
): (time: number) => Vec {
  const amplitude = rms / Math.sqrt(3);
  const f = [0, 1, 2, 3, 4, 5].map(
    (j) => (0.3 + 0.9 * naturalRandom(seed, key, purpose, j)) / rate,
  );
  const ph = [0, 1, 2, 3, 4, 5].map((j) => naturalRandom(seed, key, purpose, j + 6) * TAU);
  return (time) => {
    const s = time / 1000;
    let x = 0;
    let y = 0;
    for (let j = 0; j < 3; j++) {
      x += Math.sin(TAU * f[j]! * s + ph[j]!);
      y += Math.sin(TAU * f[j + 3]! * s + ph[j + 3]!);
    }
    return [x * amplitude, y * amplitude];
  };
}

/**
 * The hand's tremor over the whole path: about 1.3 px (both axes, root mean
 * square) at 4 to 10 Hz, as measured on players holding the cursor still.
 * A function of the time alone (per seed).
 */
export function tremor(seed: number, rate: number): (time: number) => Vec {
  const f = [0, 1, 2, 3, 4, 5].map((j) => (4 + 6 * naturalRandom(seed, j, P_TREMOR, 0)) / rate);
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

/** How far (osu! px) a drift may leave the playfield, and where it starts to be held back. */
const EDGE = 48;
const EDGE_SOFT = 24;
/** A drift starting off the playfield is back within reach of it in this share of its `ramp`. */
const EDGE_RETURN = 0.6;

/**
 * `x` kept above `lo`: unchanged from `lo + w` on, below that approaching
 * `lo` exponentially (smooth at `lo + w`).
 */
function softAbove(x: number, lo: number, w: number): number {
  return x >= lo + w ? x : lo + w * Math.exp((x - lo - w) / w);
}

/** A position kept within `EDGE` px of the playfield, softly. */
export function withinPlayfield(p: Vec): Vec {
  const x = -softAbove(-softAbove(p[0], -EDGE, EDGE_SOFT), -512 - EDGE, EDGE_SOFT);
  const y = -softAbove(-softAbove(p[1], -EDGE, EDGE_SOFT), -384 - EDGE, EDGE_SOFT);
  return [x, y];
}

/**
 * `x` kept below `hi`: unchanged up to `hi - w`, above that approaching
 * `hi` exponentially (smooth at `hi - w`).
 */
function softBelow(x: number, hi: number, w: number): number {
  return x <= hi - w ? x : hi - w * Math.exp(-(x - hi + w) / w);
}

export interface DriftSpec {
  /** Start (zero velocity) and end time. */
  readonly from: State;
  readonly t1: number;
  /** The goal at a time (it may move: a guess, then the corrected goal). */
  readonly goal: (time: number) => Vec;
  /** Time constant (beatmap ms) of the approach. */
  readonly tau: number;
  /**
   * The wander added, faded in over `ramp` ms; the pull back towards the
   * playfield (from a start off it) fades in over `EDGE_RETURN` of it.
   */
  readonly wander: ((time: number) => Vec) | null;
  readonly ramp: number;
  /**
   * How far the drift may get towards an object (not to be reached before
   * it appears): measured from `origin` along the unit `toward`, at most
   * `share` of `distance` (softly). It only holds the drift back along that
   * line, never pushes it away.
   */
  readonly cap: {
    readonly origin: Vec;
    readonly toward: Vec;
    readonly distance: number;
    readonly share: number;
  } | null;
}

/**
 * A drift: from rest, a critically damped approach towards a goal plus a
 * wander, held back by `cap` and kept near the playfield. A start outside
 * the playfield (a slider ending off it) is brought back over part of
 * `ramp` rather than at once.
 */
export function drift(spec: DriftSpec): Piece {
  const { from, goal, tau, ramp, cap } = spec;
  const at = (time: number): Vec => {
    const s = Math.max(0, time - from.t);
    const x = s / tau;
    const reach = 1 - Math.exp(-x) * (1 + x);
    let p = add(from.p, mul(sub(goal(time), from.p), reach));
    const v = clamp(s / ramp, 0, 1);
    const fade = v * v * (3 - 2 * v);
    if (spec.wander) {
      const w = spec.wander(time);
      const w0 = spec.wander(from.t);
      p = add(p, mul(sub(w, w0), fade));
    }
    /** Held back along the cap's way (only ever back). */
    const holdBack = (q: Vec): Vec => {
      if (!cap) return q;
      const along =
        ((q[0] - cap.origin[0]) * cap.toward[0] + (q[1] - cap.origin[1]) * cap.toward[1]) /
        cap.distance;
      const kept = softBelow(along, cap.share, 0.1);
      return kept === along ? q : add(q, mul(cap.toward, (kept - along) * cap.distance));
    };
    // Held back and kept near the playfield, twice: the way the cap holds
    // it back along may leave the playfield at a slant, and the pull into
    // the playfield may take it on along that way. The cap's origin is
    // within reach of the playfield too (see the caller), so the two
    // settle within two passes.
    const e = clamp(s / (EDGE_RETURN * ramp), 0, 1);
    const keepNear = (q: Vec): Vec => add(q, mul(sub(withinPlayfield(q), q), e * e * (3 - 2 * e)));
    return keepNear(holdBack(keepNear(holdBack(p))));
  };
  return { t0: from.t, t1: spec.t1, at };
}

/** The state of a piece at `time`: its position and a central-difference velocity. */
export function stateOf(piece: Piece, time: number): State {
  const e = 0.5;
  const a = piece.at(Math.max(piece.t0, time - e));
  const b = piece.at(Math.min(piece.t1, time + e));
  const dt = Math.min(piece.t1, time + e) - Math.max(piece.t0, time - e);
  return { t: time, p: piece.at(time), v: dt > 0 ? mul(sub(b, a), 1 / dt) : [0, 0] };
}
