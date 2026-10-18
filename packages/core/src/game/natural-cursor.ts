/**
 * Auto cursor style `'natural'`: a continuous path modelled on a human
 * player's cursor movement (speed carried through the hits, rounded turns,
 * scattered landing spots, a loose slider follow, and drifting and
 * wandering while waiting).
 *
 * Pure: the objects of one run (consecutive objects the style plays) and the
 * options in, a time-sampled path out. Positions are `[x, y]` pairs.
 *
 * Outline:
 *
 * 1. Aim spots (`natural/aim.ts`): centre plus a correlated Gaussian
 *    offset, small mean shifts, stacks sweeping slowly, at most 0.8 radii
 *    from the centre (the shift towards the next object and the stack spots
 *    are set in step 2).
 * 2. Keypoints (`natural/keypoints.ts`): time, position, velocity: hits,
 *    dwells before them, the follow of a lagged and smoothed slider ball,
 *    spinner points (`natural/spinner.ts`), and rests (`natural/rest.ts`):
 *    where the next object is not known yet (it has not appeared plus the
 *    reaction time), the cursor slows down, drifts and wanders until it may
 *    set off.
 * 3. Velocities of the keypoints without one: a flow-scaled Catmull-Rom
 *    tangent (`natural/flow.ts`), without a next object not known yet.
 * 4. Segments between keypoints (`natural/segments.ts`): quintic Hermite for
 *    free moves, cubic while following, plus a sideways bow and a small
 *    wobble; rests follow their own curve. Steps 3 and 4 run as one pass in
 *    order, bounding each free move, and never change an earlier segment.
 * 5. Samples on a grid, at every keypoint and on each slider's tracking grid.
 *
 * A slider whose path strays more than 1.9 radii from the ball at a tracking
 * check is rebuilt with its lag, window and lean halved, up to 8 passes, the
 * last ones with an exact follow. (Decided on a path that uses only what is
 * known when the slider's head is reached.)
 *
 * No foresight: nothing in the path before an object may be known depends
 * on that object (where it is, or whether it exists); tests check this bit
 * for bit. An object is known from when it starts to fade in plus a
 * reaction time (`NaturalObject.notBefore`).
 *
 * Random numbers are keyed by (seed, the object's index in the whole beatmap,
 * purpose), so a part of a map computed alone matches the whole map.
 */

import { buildKeypoints } from './natural/keypoints.ts';
import { buildSegments, evalSeg } from './natural/segments.ts';
import type { Segment } from './natural/segments.ts';
import type { NaturalOptions, NaturalPath, NaturalRun, Vec } from './natural/types.ts';

export type { NaturalObject, NaturalRun } from './natural/types.ts';

/**
 * Reaction time (real milliseconds) after an object appears before the
 * cursor sets off towards it (no foresight). The
 * caller turns it into beatmap time and gives each object its `notBefore`.
 */
export const NATURAL_REACTION = 120;

/** Generates the natural path of one run of objects. */
export function naturalPath(run: NaturalRun, options: NaturalOptions): NaturalPath {
  const o = options;
  const objs = run.objects;
  const seed = Math.max(1, Math.round(o.seed)) | 0;
  // Per-slider follow scale; halved where the first pass strays too far from the ball.
  let followScale = objs.map(() => 1);
  // The passes decide the follow of each slider from what is known
  // when its head is reached (a provisional path, without samples); the
  // final path then lets a slider's way out use the next object when it is
  // known by the last follow point (no foresight).
  for (let pass = 0; pass < 8; pass++) {
    const result = build(run, o, followScale, seed, false);
    const bad = checkFollow(run, result.at, 1.9);
    if (bad.length === 0) break;
    followScale = followScale.slice();
    for (const i of bad) followScale[i] = pass >= 5 ? 0 : followScale[i]! * 0.5;
  }
  const built = build(run, o, followScale, seed, true);
  return {
    moves: built.moves,
    followScale,
    leaves: built.leaves,
    end: built.end,
    at: built.at,
  };
}

/**
 * Slider indices whose cursor strays more than `limit` radii from the ball at
 * a check (or 8 ms before it).
 */
export function checkFollow(run: NaturalRun, at: (time: number) => Vec, limit: number): number[] {
  const bad: number[] = [];
  const R = run.radius;
  run.objects.forEach((s, i) => {
    if (s.kind !== 'slider') return;
    const times: number[] = [];
    for (let t = s.t + 8; t <= s.last; t += 8) times.push(t);
    for (const t of s.checks) times.push(t);
    for (const t of times) {
      for (const tt of [t, t - 8]) {
        if (tt < s.t) continue;
        const p = at(tt);
        const b = run.ballAt(i, t);
        if (Math.hypot(p[0] - b[0], p[1] - b[1]) > limit * R) {
          bad.push(i);
          return;
        }
      }
    }
  });
  return bad;
}

interface Built {
  moves: [number, number, number][];
  at: (time: number) => Vec;
  leaves: number[];
  end: { t: number; p: Vec } | null;
}

/**
 * One pass: the path with the given slider follow scales. Only the final
 * pass samples it (`moves`).
 */
function build(
  run: NaturalRun,
  options: NaturalOptions,
  followScale: readonly number[],
  seed: number,
  final: boolean,
): Built {
  const context = {
    run,
    options,
    followScale,
    seed,
    rate: run.clockRate > 0 ? run.clockRate : 1,
  };
  const { keypoints: K, leaves, end: last } = buildKeypoints(context, final);
  const segs = buildSegments(K, context);

  const fallback: Vec = K.length ? K[0]!.p : [256, 192];
  const segAt = (t: number): Segment | null => {
    if (segs.length === 0) return null;
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (segs[m]!.a.t <= t) lo = m;
      else hi = m - 1;
    }
    return segs[lo]!;
  };
  const at = (t: number): Vec => {
    const s = segAt(t);
    return s ? evalSeg(s, t) : fallback;
  };

  // ---- 5. samples: a grid, every keypoint, and each slider's own tracking grid and checks
  const times = new Set<number>();
  const interval = run.interval;
  if (K.length && final) {
    const t0 = Math.ceil(K[0]!.t / interval) * interval;
    const t1 = K[K.length - 1]!.t;
    for (let t = t0; t <= t1; t += interval) times.add(t);
  }
  if (final) for (const kp of K) times.add(kp.t);
  for (const s of run.objects) {
    if (s.kind !== 'slider' || !final) continue;
    for (let t = s.t + 8; t < s.end; t += 8) times.add(t);
    for (const t of s.checks) times.add(t);
  }
  const sorted = [...times].sort((p, q) => p - q);
  // Nothing after the last keypoint (a slider's grid may go on after it is left).
  const lastTime = K.length ? K[K.length - 1]!.t : Number.NEGATIVE_INFINITY;
  const moves: [number, number, number][] = [];
  let si = 0;
  for (const t of sorted) {
    if (t > lastTime) break;
    while (si + 1 < segs.length && segs[si + 1]!.a.t <= t) si++;
    const p = segs.length ? evalSeg(segs[si]!, t) : fallback;
    moves.push([t, p[0], p[1]]);
  }
  const end = last ? { t: last.t, p: last.keypoint.p } : null;
  return { moves, at, leaves, end };
}
