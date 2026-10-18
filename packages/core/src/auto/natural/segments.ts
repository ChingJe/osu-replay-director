/**
 * Steps 3 and 4 of the natural cursor: the velocities of the keypoints
 * without one (a flow-scaled Catmull-Rom tangent), and the segments between
 * keypoints (quintic Hermite for free moves, cubic while following, plus a
 * sideways bow and a small wobble; rests follow their own curve), each free
 * move bounded.
 */

import { clamp } from '../../math.ts';
import { hitTangent } from './flow.ts';
import { P_BOW, P_WOBBLE, naturalRandom } from './random.ts';
import { COAST_MIN, COAST_RADII, restAt, settleRest } from './rest.ts';
import { PLAYFIELD_MARGIN } from './types.ts';
import type { BuildContext, Keypoint, RestCurve, Vec } from './types.ts';

const TAU = Math.PI * 2;

/** The velocity of a keypoint whose next object is not known yet is set as if the cursor came to rest this long (ms) after it. */
const ABSENT_NEXT = 250;
/** The largest |h10| (and |h11|) of the quintic Hermite basis. */
const HERMITE5_MAX = 0.1975308642;
/**
 * A free move stays within this many radii, or this fraction of the
 * distance between its ends (whichever is more), of the straight line.
 */
const CHORD_RADII = 1;
const CHORD_FRACTION = 0.25;

export interface Segment {
  a: Keypoint;
  b: Keypoint;
  free: boolean;
  D: number;
  bow: number;
  wob: number;
  ph: [number, number, number, number];
  /** A rest (from the keypoint it began at to the departure). */
  rest?: RestCurve | undefined;
  /** The velocity it starts with when not `a.v` (see `Keypoint.lateNext`). */
  av?: Vec;
}

/** Position on segment `s` at `t` (clamped to the segment's time). */
export function evalSeg(s: Segment, t: number): Vec {
  if (s.rest) return restAt(s.rest, clamp(t, s.a.t, s.b.t));
  const { a, b } = s;
  const av = s.av ?? a.v!;
  const bv = b.v!;
  const h = b.t - a.t;
  const u = clamp((t - a.t) / h, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;
  let h00: number;
  let h10: number;
  let h01: number;
  let h11: number;
  if (s.free) {
    // Quintic Hermite with zero acceleration at both ends: a more peaked speed profile between hits.
    const u4 = u3 * u;
    const u5 = u4 * u;
    h00 = 1 - 10 * u3 + 15 * u4 - 6 * u5;
    h10 = u - 6 * u3 + 8 * u4 - 3 * u5;
    h01 = 10 * u3 - 15 * u4 + 6 * u5;
    h11 = -4 * u3 + 7 * u4 - 3 * u5;
  } else {
    h00 = 2 * u3 - 3 * u2 + 1;
    h10 = u3 - 2 * u2 + u;
    h01 = -2 * u3 + 3 * u2;
    h11 = u3 - u2;
  }
  let x = h00 * a.p[0] + h10 * h * av[0] + h01 * b.p[0] + h11 * h * bv[0];
  let y = h00 * a.p[1] + h10 * h * av[1] + h01 * b.p[1] + h11 * h * bv[1];
  const env = 16 * u2 * (1 - u) * (1 - u); // zero value and slope at both ends
  if (s.bow !== 0) {
    const dx = (b.p[0] - a.p[0]) / s.D;
    const dy = (b.p[1] - a.p[1]) / s.D;
    x += -dy * s.bow * s.D * env;
    y += dx * s.bow * s.D * env;
  }
  if (s.wob > 0) {
    const ts = t / 1000;
    x +=
      s.wob *
      env *
      0.5 *
      (Math.sin(TAU * s.ph[2] * ts + s.ph[0]) + 0.5 * Math.sin(TAU * s.ph[3] * 1.7 * ts + s.ph[1]));
    y +=
      s.wob *
      env *
      0.5 *
      (Math.cos(TAU * s.ph[3] * ts + s.ph[1]) + 0.5 * Math.cos(TAU * s.ph[2] * 1.3 * ts + s.ph[0]));
  }
  return [x, y];
}

/**
 * Gives the keypoints `K` their velocities and returns the segments between
 * them, in order. Settles the rests (their keypoints' positions) on the way.
 */
export function buildSegments(K: Keypoint[], context: BuildContext): Segment[] {
  const { run, options: o, followScale, seed, rate } = context;
  const R = run.radius;
  const objs = run.objects;
  const rnd = naturalRandom;
  const gid = (i: number): number => objs[i]!.index;

  /** The object a keypoint belongs to, or -1. */
  const ownerOf = (kp: Keypoint): number => {
    if (kp.hit >= 0) return kp.hit;
    if (typeof kp.chain === 'number') return kp.chain;
    if (typeof kp.chain === 'string') return Number(kp.chain.slice(1));
    return -1;
  };
  /** The flow-scaled tangent of keypoint `k` between neighbours `a` (at index `ka`) and `b`. */
  const tangentAt = (k: number, kp: Keypoint, a: Keypoint, b: Keypoint, ka: number): Vec => {
    const hi = kp.t - a.t;
    const ho = b.t - kp.t;
    const si: Vec = [(kp.p[0] - a.p[0]) / hi, (kp.p[1] - a.p[1]) / hi];
    const so: Vec = [(b.p[0] - kp.p[0]) / ho, (b.p[1] - kp.p[1]) / ho];
    // the gap that sets how much speed is carried: time to the free (non-follow) neighbours
    let g = Number.POSITIVE_INFINITY;
    if (!(a.chain !== null && a.chain === kp.chain)) g = Math.min(g, hi);
    if (!(b.chain !== null && b.chain === kp.chain)) g = Math.min(g, ho);
    if (!Number.isFinite(g)) g = Math.min(hi, ho);
    let v = hitTangent(
      si,
      so,
      hi,
      ho,
      g,
      o,
      kp.leave ? 1.3 : 1,
      kp.leave ? 185 : a.chain !== null && a.chain === kp.chain ? g : hi,
      kp.side ?? null,
    );
    // Arriving out of a dwell: almost at rest.
    const prevKp = K[k - 1];
    if (prevKp?.hold && ka !== k - 1) {
      const h = kp.t - prevKp.t;
      // At most 0.02 px/ms and 4 px of extra travel over the dwell: a fixed
      // 0.02 px/ms would carry the cursor up to 20 px off the note over a
      // long wait (arrival > 0).
      const lim =
        (0.3 * Math.hypot(kp.p[0] - prevKp.p[0], kp.p[1] - prevKp.p[1])) / h +
        Math.min(0.02, 4 / h);
      const l = Math.hypot(v[0], v[1]);
      if (l > lim) v = [(v[0] * lim) / l, (v[1] * lim) / l];
    }
    if (typeof kp.chain === 'number' && kp.hit >= 0 && followScale[kp.chain]! < 1) {
      v = [v[0] * followScale[kp.chain]!, v[1] * followScale[kp.chain]!];
    }
    return v;
  };
  /** Step 3 for keypoint `k`: its velocity (unless given), capped for the move out of it. */
  const velocityAt = (k: number): void => {
    const kp = K[k]!;
    if (kp.fixedV) return;
    // Neighbours for the direction and speed: skip the hold points of long gaps (they only shape the dwell).
    let ka = k - 1;
    let kb = k + 1;
    while (K[ka] && K[ka]!.hold && K[ka - 1]) ka--;
    while (K[kb] && K[kb]!.hold && K[kb + 1]) kb++;
    const a = K[ka];
    let b = K[kb];
    // A next object not known yet when the move
    // into this keypoint began (for a slider's leave: when its head was
    // reached) is not used: as if the cursor came to rest after it.
    const knownBy = kp.knownBy ?? K[k - 1]?.t ?? Number.NEGATIVE_INFINITY;
    const nextObject = b ? ownerOf(b) : -1;
    const absent =
      !b ||
      K[k + 1]?.rest !== undefined ||
      (nextObject >= 0 && nextObject !== ownerOf(kp) && objs[nextObject]!.notBefore > knownBy);
    if (!kp.v) {
      if (!a || (!b && kp.hit < 0 && !kp.leave && typeof kp.chain !== 'string')) {
        kp.v = [0, 0];
        return;
      }
      if (absent)
        b = { t: kp.t + ABSENT_NEXT, p: kp.p, v: null, chain: null, hit: -1, hold: false };
      kp.v = tangentAt(k, kp, a, b!, ka);
    }
    // Keep what this velocity adds to the free move out of here within
    // half the bound of that move (the other half is for the far end and the
    // bow, see `bound`). Decided with what is known when the move into here
    // began: where the move goes when known, else as for a rest.
    // (The same whether a rest follows or not: that depends on the next
    // object, which may not be known yet.)
    const out = K[k + 1];
    if (out && !(out.chain !== null && out.chain === kp.chain)) {
      const speed = Math.hypot(kp.v[0], kp.v[1]);
      let cap: number;
      if (absent || !b || out.rest) {
        cap = (COAST_RADII * R) / (0.4 * COAST_MIN * rate);
      } else {
        const chord = Math.hypot(b.p[0] - kp.p[0], b.p[1] - kp.p[1]);
        const allowed = Math.max(CHORD_RADII * R, CHORD_FRACTION * chord);
        cap = (0.5 * allowed) / ((out.t - kp.t) * HERMITE5_MAX);
      }
      if (speed > cap) kp.v = [(kp.v[0] * cap) / speed, (kp.v[1] * cap) / speed];
    }
  };
  // ---- 4. per-segment bow and wobble
  const segs: Segment[] = [];
  /** Index of the first hit keypoint after each keypoint (instead of a slice and find per segment). */
  const nextHit = new Array<number>(K.length + 1).fill(-1);
  for (let k = K.length - 1; k >= 0; k--) nextHit[k] = K[k]!.hit >= 0 ? k : nextHit[k + 1]!;
  /** Step 4 for the segment from keypoint `k` to the next: its bow and wobble. */
  const makeSegment = (k: number): Segment => {
    const a = K[k]!;
    const b = K[k + 1]!;
    const free = !(a.chain !== null && a.chain === b.chain) && !b.rest;
    const D = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    const id = b.hit >= 0 ? gid(b.hit) : 1000000 + Math.round(b.t);
    let bow = 0;
    if (free && D > 0.5 * R && o.bow > 0.5) {
      // sign: mostly the side away from the object after (rounding into it)
      const nk = k + 2 < K.length ? nextHit[k + 2]! : -1;
      // Only an object that is known by then.
      const nx = nk >= 0 && objs[K[nk]!.hit]!.notBefore <= a.t ? K[nk]! : null;
      let side = rnd(seed, id, P_BOW, 0) < 0.5 ? 1 : -1;
      if (nx) {
        const cr = (b.p[0] - a.p[0]) * (nx.p[1] - b.p[1]) - (b.p[1] - a.p[1]) * (nx.p[0] - b.p[0]);
        if (Math.abs(cr) > 1e-6 && rnd(seed, id, P_BOW, 1) < 0.7) side = -Math.sign(cr);
      }
      bow = side * Math.max(0, o.bow - 0.5) * 2 * 0.08 * (0.5 + rnd(seed, id, P_BOW, 2));
    }
    const dur = b.t - a.t;
    const wob = free && dur > 120 ? o.drift * 1.6 : 0; // px, wobble amplitude in slow segments
    return {
      rest: b.rest?.curve,
      a,
      b,
      free,
      D,
      bow,
      wob,
      ph: [
        rnd(seed, id, P_WOBBLE, 0) * TAU,
        rnd(seed, id, P_WOBBLE, 1) * TAU,
        3 + 4 * rnd(seed, id, P_WOBBLE, 2),
        5 + 4 * rnd(seed, id, P_WOBBLE, 3),
      ],
    };
  };

  // Bound every free segment. The endpoint velocities are multiplied by the
  // segment's duration, which with a fast exit (from a slider or a spinner)
  // could carry the cursor far off and back. The velocity
  // at the start of a move is capped when it is computed (step 3, with what
  // is known by then); here the velocity at the far end (unless it is that of
  // a follow, a spinner or a rest) and the bow are reduced until the segment
  // stays within max(CHORD_RADII radii, CHORD_FRACTION of its length) of its
  // chord and within PLAYFIELD_MARGIN of the playfield. The chord of a
  // segment is that of the move it is part of: from the keypoint the cursor
  // left (a click, the end of a follow, spinning or a rest) to the one it
  // goes to, across the dwell points. Rests are bounded by construction
  // (within a radius of where they began). Nothing here reaches back into an
  // earlier segment (no foresight).
  const anchor = (kp: Keypoint): boolean => !kp.hold && !kp.rest;
  const chordFrom: Vec[] = [];
  const chordTo: Vec[] = [];
  {
    let last: Vec = K.length ? K[0]!.p : [0, 0];
    for (let k = 0; k < K.length; k++) {
      if (anchor(K[k]!)) last = K[k]!.p;
      chordFrom.push(last);
    }
    let next: Vec = K.length ? K[K.length - 1]!.p : [0, 0];
    for (let k = K.length - 1; k >= 0; k--) {
      if (anchor(K[k]!)) next = K[k]!.p;
      chordTo[k] = next;
    }
  }
  const excursion = (s: Segment, k: number): { off: number; out: number; length: number } => {
    const from = chordFrom[k]!;
    const to = chordTo[k + 1]!;
    const ax = from[0];
    const ay = from[1];
    const dx = to[0] - ax;
    const dy = to[1] - ay;
    const l2 = dx * dx + dy * dy;
    let off = 0;
    let out = 0;
    const steps = 32;
    for (let j = 0; j <= steps; j++) {
      const t = s.a.t + ((s.b.t - s.a.t) * j) / steps;
      const [x, y] = evalSeg(s, t);
      const u = l2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1) : 0;
      off = Math.max(off, Math.hypot(x - ax - u * dx, y - ay - u * dy));
      out = Math.max(out, -x, x - 512, -y, y - 384);
    }
    return { off, out, length: Math.sqrt(l2) };
  };
  const bound = (s: Segment, k: number): void => {
    for (let iter = 0; iter < 60; iter++) {
      const { off, out, length } = excursion(s, k);
      const allowed = Math.max(CHORD_RADII * R, CHORD_FRACTION * length) - 0.5;
      if (off <= allowed && out <= PLAYFIELD_MARGIN - 0.5) break;
      let any = false;
      const b = s.b;
      if (!b.fixedV && b.v && (b.v[0] !== 0 || b.v[1] !== 0)) {
        b.v = iter >= 50 ? [0, 0] : [b.v[0] * 0.8, b.v[1] * 0.8];
        any = true;
      }
      if (s.bow !== 0) {
        s.bow = iter >= 50 ? 0 : s.bow * 0.8;
        any = true;
      }
      if (!any) break;
    }
  };
  // Steps 3 and 4 in one pass, in order: a keypoint's velocity, then the
  // segment into it, bounded by changing only that velocity (which the next
  // segment then starts with); a rest is settled from the velocity it
  // begins with once that is final. Nothing reaches back into an earlier
  // segment, so nothing earlier depends on later objects (no foresight).
  for (let k = 0; k < K.length; k++) {
    if (K[k]!.rest) settleRest(K[k]!, K[k - 1]!, context);
    else velocityAt(k);
    if (k >= 1) {
      const segment = makeSegment(k - 1);
      const a = segment.a;
      if (a.lateNext && segment.free && !segment.rest && a.v) {
        const from = chordFrom[k - 1]!;
        const to = chordTo[k]!;
        const allowed = Math.max(
          CHORD_RADII * R,
          CHORD_FRACTION * Math.hypot(to[0] - from[0], to[1] - from[1]),
        );
        const speed = Math.hypot(a.v[0], a.v[1]);
        const cap = (0.5 * allowed) / ((segment.b.t - a.t) * HERMITE5_MAX);
        if (speed > cap) segment.av = [(a.v[0] * cap) / speed, (a.v[1] * cap) / speed];
      }
      segs.push(segment);
      if (segment.free && !segment.rest) bound(segment, k - 1);
    }
  }
  return segs;
}
