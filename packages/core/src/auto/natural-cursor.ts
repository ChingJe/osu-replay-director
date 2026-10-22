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
 *    one flowing move between close hits (in streams one curve through
 *    the notes); otherwise a wait of one kind (`natural/waits/`), often
 *    getting part of the way towards the next object (towards a guess of
 *    it before it appears), then the last move and settling.
 * 5. Samples like a replay's frames, exact at every press and while an
 *    object is tracked, plus the hand's tremor and wobble.
 *
 * Random numbers are keyed by (seed, the object's index in the whole
 * beatmap, purpose), and every piece depends only on its objects and their
 * neighbours (the landing spots also, fading fast, on the ones before), so
 * that a part of a map computed alone matches the whole map.
 */

import { add, angleBetween, len, sub } from './natural/geometry.ts';
import { FRAME } from './natural/frame.ts';
import { PLAYFIELD_CENTRE } from '../objects/playfield.ts';
import { STILL_BLEND } from './natural/waits/lift.ts';
import { aimSpots, pressSpot } from './natural/aim.ts';
import { hitVelocity, turningBack } from './natural/flow.ts';
import type { Leg } from './natural/flow.ts';
import { followSlider, leaveTime } from './natural/follow.ts';
import { planGap, planRest } from './natural/gaps.ts';
import { naturalStyle, tunedStyle } from './natural/style.ts';
import { planKeys } from './natural/keys.ts';
import { stateOf, stillWhenStopped, tremor } from './natural/pieces.ts';
import { shownAfter, spinPiece } from './natural/spinner.ts';
import { gapSpans, motionJitter } from './natural/jitter.ts';
import type { MovingSpan } from './natural/jitter.ts';
import { pressTimes } from './natural/timing.ts';
import { P_FRAME, naturalRandom } from './natural/random.ts';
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
export { FRAME as NATURAL_FRAME } from './natural/frame.ts';

/** Share of the frames with another frame before the next. */
const EXTRA_FRAMES = 0.35;
/** How long (real ms) the cursor starts before the first object of the map. */
const LEAD_IN = 2000;
/** How long (real ms) it rests after the last one. */
const REST_AFTER = 1000;

/** Generates the natural path and presses of one run of objects. */
export function naturalPath(run: NaturalRun, options: NaturalOptions): NaturalPath {
  const seed = Math.max(1, Math.round(options.seed)) | 0;
  const rate = run.clockRate > 0 ? run.clockRate : 1;
  const { tuning } = options;
  const context: Context = {
    run,
    seed,
    rate,
    style: tunedStyle(naturalStyle(seed), tuning),
    tuning,
  };
  const objs = run.objects;
  const R = run.radius;
  const presses = pressTimes(context);
  const keyPlan = planKeys(context, options.keys, presses);
  const shake = tremor(seed, rate);
  // Where each object is pressed, the tremor at the press taken into account.
  const aims = aimSpots(context).map((aim, k) => {
    if (!aim) return null;
    const t = shake(presses[k]!);
    return sub(pressSpot(context, k, add(aim, t), presses[k]!), t);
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
      const spin = spinPiece(ob, seed, from, rate, shownAfter(objs, k, R));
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
    const { arrive: v, leave: vOut } = hitVelocity(context, legIn(k), out, ob.index);
    const entry: State = { t: press, p: aim, v };
    entries.push(entry);
    if (ob.kind === 'circle') {
      objectPieces.push(null);
      exits.push({ ...entry, v: vOut });
      leaves.push(press);
      continue;
    }
    const leave = leaveTime(ob, nextPress, rate);
    const follow = followSlider(
      context,
      k,
      press,
      aim,
      v,
      leave,
      next && next.kind !== 'spinner' ? { aim: aims[k + 1]!, t: presses[k + 1]! } : null,
    );
    objectPieces.push(follow);
    exits.push(stateOf(follow, leave));
    leaves.push(leave);
  }

  // The pieces in order: the way to each object, the object itself.
  const pieces: Piece[] = [];
  /** The moves between objects (from leaving one to the next press, but the waiting). */
  const moving: MovingSpan[] = [];
  for (let k = 0; k < objs.length; k++) {
    const ob = objs[k]!;
    const entry = entries[k]!;
    const exit: State =
      k > 0
        ? exits[k - 1]!
        : run.start
          ? { t: Math.min(run.start.t, entry.t), p: run.start.p, v: [0, 0] }
          : { t: entry.t - LEAD_IN * rate, p: [PLAYFIELD_CENTRE.x, PLAYFIELD_CENTRE.y], v: [0, 0] };
    const way = planGap(context, {
      exit,
      hit: entry,
      centre: [ob.x, ob.y],
      appear: ob.appear,
      key: ob.index,
      arcRoom: 1 - Math.max(turnsBack(objs, k - 1), turnsBack(objs, k)),
    });
    const gapReal = (entry.t - exit.t) / rate;
    moving.push(...gapSpans(way, gapReal, len(sub(entry.p, exit.p)) / R, tuning.streamJitter));
    pieces.push(...way);
    const own = objectPieces[k];
    if (own) pieces.push(own);
  }
  const last = exits[exits.length - 1];
  if (last && run.endHold) {
    pieces.push(...planRest(context, last, REST_AFTER * rate, objs[objs.length - 1]!.index));
  }

  const at = pathFunction(pieces);
  const wobble = motionJitter(seed, rate, at, moving);
  // Stopped dead: the tremor too stays as it was when it stopped.
  const still = pieces.flatMap((piece) => piece.still ?? []);
  const offset = stillWhenStopped(
    still,
    (time) => add(shake(time), wobble(time)),
    STILL_BLEND * rate,
  );
  const moves = sample(context, pieces, presses, at, offset);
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

/**
 * How much the way turns back at circle `k` of `objs` (0 to 1, see
 * `turningBack`), from the places of it and its neighbours; 0 where it is
 * no circle between two objects the cursor moves between.
 */
function turnsBack(objs: NaturalRun['objects'], k: number): number {
  const [a, b, c] = [objs[k - 1], objs[k], objs[k + 1]];
  if (!a || !b || !c || a.kind === 'spinner' || b.kind !== 'circle' || c.kind === 'spinner') {
    return 0;
  }
  const into = sub([b.x, b.y], [a.ex, a.ey]);
  const onward = sub([c.x, c.y], [b.x, b.y]);
  if (len(into) < 1e-6 || len(onward) < 1e-6) return 0;
  return turningBack((Math.abs(angleBetween(into, onward)) * 180) / Math.PI);
}

/** The path as one function of time over its pieces (clamped at both ends). */
function pathFunction(pieces: readonly Piece[]): (time: number) => Vec {
  const usable = pieces.filter((piece) => piece.t1 > piece.t0);
  return (time) => {
    if (usable.length === 0) return pieces[0]?.at(time) ?? [PLAYFIELD_CENTRE.x, PLAYFIELD_CENTRE.y];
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

/**
 * The samples: frames like a replay's, every press, each slider's tracking
 * grid and scoring points; with the tremor.
 *
 * Players' replays have a frame about every 16.7 ms (60 a second, real
 * time), and another frame in between about a third of the time; and a
 * tablet reports the pen 133 or 200 times a second, so a frame shows where
 * the pen was at the last report. The frames here do the same (the grid
 * keyed by its number in time, so a part of a map matches the whole), but
 * only between objects: while a slider is tracked (from its start or
 * press, whichever is first, to its end) or a spinner spun, every frame
 * shows the path where it is, as the game judges a slider on every frame
 * and a ball fast enough runs out of reach of a position even a few ms
 * old. Presses, each slider's 8 ms grid and scoring points and a spinner's
 * first and last frames are added exactly too.
 */
function sample(
  context: Context,
  pieces: readonly Piece[],
  presses: readonly number[],
  at: (time: number) => Vec,
  shake: (time: number) => Vec,
): [number, number, number][] {
  const { run, seed, rate, style } = context;
  if (pieces.length === 0) return [];
  const first = pieces[0]!.t0;
  let lastTime = Number.NEGATIVE_INFINITY;
  for (const piece of pieces) lastTime = Math.max(lastTime, piece.t1);
  const frame = FRAME * rate;
  const report = style.reportPeriod * rate;
  /** Frames of the replay-like grid: shown where the pen was last reported. */
  const grid = new Set<number>();
  for (let k = Math.ceil(first / frame); k * frame <= lastTime; k++) {
    grid.add(k * frame);
    if (naturalRandom(seed, k, P_FRAME, 0) < EXTRA_FRAMES) {
      grid.add((k + naturalRandom(seed, k, P_FRAME, 1)) * frame);
    }
  }
  const exact = new Set<number>([first, lastTime]);
  for (const t of presses) exact.add(t);
  run.objects.forEach((ob, k) => {
    if (ob.kind === 'spinner') {
      // The game turns a spinner only at frames strictly inside it (in whole
      // ms), the first of them only noting the angle: samples right after
      // its start and right before its end waste the least of it.
      const start = Math.trunc(ob.t) + 1;
      const end = Math.trunc(ob.end) - 1;
      if (end > start) exact.add(start).add(end);
    }
    if (ob.kind !== 'slider') return;
    // Its start too: a head pressed early is tracked from the first sample in the slider.
    exact.add(ob.t);
    for (let t = ob.t + 8; t < ob.end; t += 8) if (t > presses[k]!) exact.add(t);
    for (const t of ob.checks) exact.add(t);
  });
  /** Spans (sorted by start) in which every frame is exact: sliders tracked, spinners spun. */
  const tracked: [number, number][] = [];
  run.objects.forEach((ob, k) => {
    if (ob.kind === 'slider') tracked.push([Math.min(ob.t, presses[k]!), ob.end]);
    else if (ob.kind === 'spinner') tracked.push([ob.t, ob.end]);
  });
  tracked.sort((a, b) => a[0] - b[0]);
  let span = 0;
  const all = new Map<number, number>();
  for (const t of [...grid].sort((a, b) => a - b)) {
    if (t < first || t > lastTime) continue;
    while (span < tracked.length && tracked[span]![1] < t) span++;
    const exactHere = span < tracked.length && tracked[span]![0] <= t;
    all.set(t, exactHere ? t : Math.max(first, Math.floor(t / report) * report));
  }
  for (const t of exact) if (t >= first && t <= lastTime) all.set(t, t);
  // Never shown earlier than a frame before it (after a judged frame).
  let shown = Number.NEGATIVE_INFINITY;
  return [...all]
    .sort((a, b) => a[0] - b[0])
    .map(([t, seen]) => {
      shown = Math.max(shown, seen);
      const p = add(at(shown), shake(shown));
      return [t, p[0], p[1]];
    });
}
