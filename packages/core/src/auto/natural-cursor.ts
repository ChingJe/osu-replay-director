/**
 * Auto cursor style `'natural'`: a path, key presses and timing modelled on
 * measurements of top players' replays.
 *
 * Pure: the objects of one run (consecutive objects the style plays) and the
 * options in, a time-sampled path and the presses out. Positions are
 * `[x, y]` pairs. The measured values behind each part are given in its
 * module.
 *
 * Outline:
 *
 * 1. Press times (`natural/timing.ts`): on time plus a correlated human
 *    timing error, within three quarters of the 300 window.
 * 2. Keys (`natural/keys.ts`): which key presses each object and when it
 *    goes up, by the key style.
 * 3. Landing spots (`natural/aim.ts`) and the velocity there
 *    (`natural/flow.ts`).
 * 4. Pieces of path, each local to an object and its neighbours: the
 *    follow of a slider (`natural/follow.ts`), the spinning
 *    (`natural/spinner.ts`) and the way between objects (`natural/gaps.ts`):
 *    one flowing move between close hits; otherwise coasting, waiting and
 *    drifting part of the way towards the next object (towards a guess of it
 *    before it appears), the last move and settling.
 * 5. Samples on a grid, at every press and on each slider's tracking grid
 *    and scoring points, plus the hand's tremor.
 *
 * Random numbers are keyed by (seed, the object's index in the whole
 * beatmap, purpose), and every piece depends only on its objects and their
 * neighbours (the landing spots also, fading fast, on the ones before), so
 * that a part of a map computed alone matches the whole map.
 */

import { add, capLength, sub } from './natural/geometry.ts';
import { AIM_LIMIT, HEAD_AIM_LIMIT, aimSpots } from './natural/aim.ts';
import { hitVelocity } from './natural/flow.ts';
import type { Leg } from './natural/flow.ts';
import { followSlider, leaveTime } from './natural/follow.ts';
import { planGap, planRest } from './natural/gaps.ts';
import { planKeys } from './natural/keys.ts';
import { stateOf, tremor } from './natural/pieces.ts';
import { spinPiece } from './natural/spinner.ts';
import { motionJitter } from './natural/jitter.ts';
import { pressTimes } from './natural/timing.ts';
import type {
  Context,
  NaturalOptions,
  NaturalPath,
  NaturalPress,
  NaturalRun,
  Piece,
  State,
  Vec,
} from './natural/types.ts';

export type { NaturalObject, NaturalRun } from './natural/types.ts';

/** How long (real ms) the cursor starts before the first object of the map. */
const LEAD_IN = 2000;
/** How long (real ms) it rests after the last one. */
const REST_AFTER = 1000;

/** Generates the natural path and presses of one run of objects. */
export function naturalPath(run: NaturalRun, options: NaturalOptions): NaturalPath {
  const seed = Math.max(1, Math.round(options.seed)) | 0;
  const rate = run.clockRate > 0 ? run.clockRate : 1;
  const context: Context = { run, seed, rate };
  const objs = run.objects;
  const R = run.radius;
  const presses = pressTimes(context);
  const keyPlan = planKeys(context, options.keys, presses);
  const shake = tremor(seed, rate);
  const aims = aimSpots(context).map((aim, k) => {
    if (!aim) return null;
    // Within the limit with the tremor at the press added.
    const ob = objs[k]!;
    const centre: Vec = [ob.x, ob.y];
    const t = shake(presses[k]!);
    const limit = (ob.kind === 'slider' ? HEAD_AIM_LIMIT : AIM_LIMIT) * R;
    return sub(add(centre, capLength(sub(add(aim, t), centre), limit)), t);
  });

  // Where each object is entered and left.
  const exits: State[] = [];
  const entries: State[] = [];
  const objectPieces: (Piece | null)[] = [];
  const leaves: number[] = [];
  /** The leg from where the cursor leaves object k - 1 (or the run's start) to object k's press. */
  const legIn = (k: number): Leg | null => {
    const here: Vec = [objs[k]!.x, objs[k]!.y];
    const before = objs[k - 1];
    if (!before) {
      return run.start ? { d: sub(here, run.start.p), dt: presses[k]! - run.start.t } : null;
    }
    if (before.kind === 'spinner') return null;
    // From when the cursor left it (a slider is left after its last scoring point).
    return { d: sub(here, [before.ex, before.ey]), dt: presses[k]! - leaves[k - 1]! };
  };
  for (let k = 0; k < objs.length; k++) {
    const ob = objs[k]!;
    const press = presses[k]!;
    const next = objs[k + 1];
    const nextPress = next ? presses[k + 1]! : (run.next?.t ?? null);
    if (ob.kind === 'spinner') {
      const from = k > 0 ? exits[k - 1]!.p : (run.start?.p ?? null);
      const spin = spinPiece(ob, seed, from, rate);
      entries.push(spin.start);
      objectPieces.push(spin.piece);
      exits.push(stateOf(spin.piece, ob.end));
      leaves.push(ob.end);
      continue;
    }
    const aim = aims[k]!;
    let out: Leg | null = null;
    if (ob.kind === 'slider') {
      const dt = Math.min(ob.end - ob.t, 60 * rate);
      out = dt > 0 ? { d: sub(run.ballAt(k, ob.t + dt), [ob.x, ob.y]), dt } : null;
    } else if (next && next.kind !== 'spinner') {
      out = { d: sub([next.x, next.y], [ob.x, ob.y]), dt: presses[k + 1]! - press };
    }
    const v = hitVelocity(legIn(k), out, rate, seed, ob.index);
    const entry: State = { t: press, p: aim, v };
    entries.push(entry);
    if (ob.kind === 'circle') {
      objectPieces.push(null);
      exits.push(entry);
      leaves.push(press);
      continue;
    }
    const leave = leaveTime(ob, nextPress, rate);
    const nextAim = next && next.kind !== 'spinner' ? aims[k + 1]! : null;
    const follow = followSlider(context, k, press, aim, v, leave, nextAim);
    objectPieces.push(follow);
    exits.push(stateOf(follow, leave));
    leaves.push(leave);
  }

  // The pieces in order: the way to each object, the object itself.
  const pieces: Piece[] = [];
  /** The moves between objects (from leaving one to the next press). */
  const moving: [number, number][] = [];
  for (let k = 0; k < objs.length; k++) {
    const ob = objs[k]!;
    const entry = entries[k]!;
    const exit: State =
      k > 0
        ? exits[k - 1]!
        : run.start
          ? { t: Math.min(run.start.t, entry.t), p: run.start.p, v: [0, 0] }
          : { t: entry.t - LEAD_IN * rate, p: [256, 192], v: [0, 0] };
    const after = objs[k + 1];
    const before = objs[k - 2];
    moving.push([exit.t, entry.t]);
    pieces.push(
      ...planGap(context, {
        exit,
        hit: entry,
        centre: [ob.x, ob.y],
        appear: ob.appear,
        key: ob.index,
        before: before && before.kind !== 'spinner' ? [before.ex, before.ey] : null,
        after: after ? [after.x, after.y] : null,
      }),
    );
    const own = objectPieces[k];
    if (own) pieces.push(own);
  }
  const last = exits[exits.length - 1];
  if (last && run.endHold) {
    pieces.push(...planRest(context, last, REST_AFTER * rate, objs[objs.length - 1]!.index));
  }

  const at = pathFunction(pieces);
  const wobble = motionJitter(seed, rate, at, moving);
  const moves = sample(context, pieces, presses, at, (time) => add(shake(time), wobble(time)));
  const pressList: NaturalPress[] = objs.map((_, k) => ({
    object: k,
    time: presses[k]!,
    key: keyPlan.keys[k]!,
    release: keyPlan.releases[k]!,
  }));
  return {
    moves,
    presses: pressList,
    leaves,
    end: last ? { t: last.t, p: last.p } : null,
    at,
  };
}

/** The path as one function of time over its pieces (clamped at both ends). */
function pathFunction(pieces: readonly Piece[]): (time: number) => Vec {
  const usable = pieces.filter((piece) => piece.t1 > piece.t0);
  return (time) => {
    if (usable.length === 0) return pieces[0]?.at(time) ?? [256, 192];
    let lo = 0;
    let hi = usable.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (usable[mid]!.t0 <= time) lo = mid;
      else hi = mid - 1;
    }
    return usable[lo]!.at(time);
  };
}

/** The samples: a grid, every press, each slider's tracking grid and scoring points; with the tremor. */
function sample(
  context: Context,
  pieces: readonly Piece[],
  presses: readonly number[],
  at: (time: number) => Vec,
  shake: (time: number) => Vec,
): [number, number, number][] {
  const { run } = context;
  if (pieces.length === 0) return [];
  const first = pieces[0]!.t0;
  let lastTime = Number.NEGATIVE_INFINITY;
  for (const piece of pieces) lastTime = Math.max(lastTime, piece.t1);
  const times = new Set<number>();
  const interval = run.interval;
  for (let t = Math.ceil(first / interval) * interval; t <= lastTime; t += interval) times.add(t);
  times.add(first);
  times.add(lastTime);
  for (const t of presses) times.add(t);
  run.objects.forEach((ob, k) => {
    if (ob.kind === 'spinner') {
      // The game turns a spinner only at frames strictly inside it (in whole
      // ms), the first of them only noting the angle: samples right after
      // its start and right before its end waste the least of it.
      const start = Math.trunc(ob.t) + 1;
      const end = Math.trunc(ob.end) - 1;
      if (end > start) times.add(start).add(end);
    }
    if (ob.kind !== 'slider') return;
    // Its start too: a head pressed early is tracked from the first sample in the slider.
    times.add(ob.t);
    for (let t = ob.t + 8; t < ob.end; t += 8) if (t > presses[k]!) times.add(t);
    for (const t of ob.checks) times.add(t);
  });
  const sorted = [...times].filter((t) => t >= first && t <= lastTime).sort((a, b) => a - b);
  return sorted.map((t) => {
    const p = add(at(t), shake(t));
    return [t, p[0], p[1]];
  });
}
