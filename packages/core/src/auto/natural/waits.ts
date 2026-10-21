/**
 * Waiting with nothing to press yet: one kind of waiting for the whole wait.
 *
 * Players' waits (from leaving an object to the next one appearing, 400 ms
 * or more, measured from recorded plays), clustered on the size of their largest
 * move, how much they move besides it, how much that turns and how much of
 * the time they are still, fall into four kinds:
 *
 * - `stay`: hardly moves from where the hit left it (9 % of the waits; a
 *   third of the short waits by a near object).
 * - `shift`: carries on from the hit into one move, mostly part of the way
 *   towards the next object (median 4 radii, in 270 ms), then keeps fairly
 *   still with now and then a small move (24 %).
 * - `glide`: one slow move over most of the wait (0.8 of it, median),
 *   mostly towards the next object (37 %; most short waits).
 * - `restless`: a move like `shift`, then keeps moving: curving scribbles
 *   and loops around where it got to, about 5 radii of path a second (30 %;
 *   two thirds to three quarters of the waits of 2.5 s or more).
 *
 * At rest the hand still creeps slowly (see `addCreep`), as players' do.
 *
 * How common each is depends on the wait's length and on how far the next
 * object is (`KIND_SHARE`), and on the player (see `NaturalStyle.waitBias`).
 *
 * Every move is a sub-movement (see `submoves.ts`) that ends inside the
 * allowed area (see `area.ts`), clear of its edge; the path is checked
 * against the area and made simpler until it holds, so the cursor neither
 * meets the playfield's edge nor stops against the anticipation's cap.
 */

import { clamp } from '../../math.ts';
import { type Area, inArea, towardsArea } from './area.ts';
import { add, dot, len, mul, rotate, sub, unit } from './geometry.ts';
import { P_WAIT, naturalRandom } from './random.ts';
import { type SubMove, subMovePath, subMoveTime } from './submoves.ts';
import type { Context, Piece, State, Vec } from './types.ts';

const TAU = Math.PI * 2;

export const WAIT_KINDS = ['stay', 'shift', 'glide', 'restless'] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];

/**
 * Players' share of each kind (stay, shift, glide, restless) by the wait's
 * length (real ms, from), for the next object within 2 radii, 2 to 5 and
 * further.
 */
const KIND_SHARE: readonly (readonly [number, readonly (readonly number[])[]])[] = [
  [
    400,
    [
      [0.3, 0.2, 0.38, 0.12],
      [0.31, 0.16, 0.42, 0.11],
      [0.07, 0.12, 0.74, 0.08],
    ],
  ],
  [
    700,
    [
      [0.04, 0.25, 0.53, 0.19],
      [0.04, 0.31, 0.35, 0.31],
      [0.03, 0.22, 0.58, 0.17],
    ],
  ],
  [
    1200,
    [
      [0.15, 0.25, 0.2, 0.4],
      [0.02, 0.38, 0.15, 0.46],
      [0.02, 0.41, 0.27, 0.31],
    ],
  ],
  [
    2500,
    [
      [0.05, 0.3, 0.03, 0.62],
      [0.02, 0.2, 0.05, 0.75],
      [0.02, 0.2, 0.03, 0.76],
    ],
  ],
  [
    6000,
    [
      [0.05, 0.33, 0.02, 0.6],
      [0.02, 0.33, 0.02, 0.67],
      [0.02, 0.32, 0.02, 0.68],
    ],
  ],
];

/** Real ms between the samples of a wait's path. */
const STEP = 2;
/** The coast of `stay` (real ms of the speed at the hit carried on, and the most in radii). */
const COAST_MS = 50;
const COAST_MOST = 0.5;
/**
 * `glide`: its move's share of the wait (median and log spread), and at
 * most how many times players' median time for its length it takes
 * (players' glides take 250 to 870 ms, 10th to 90th percentile).
 */
const GLIDE_SHARE = 0.8;
const GLIDE_SPREAD = 0.2;
const GLIDE_LONGEST = 1.6;
/** The bow of the first move (share of its length, standard deviation). */
const FIRST_BEND = 0.08;
/**
 * The time of the moves after a wait's first as a share of players'
 * median for their length (that median is of all moves; the restless ones
 * are quicker: their bursts of motion take 190 ms over 3.4 radii and peak
 * at 0.87 px/ms, median).
 */
const WAIT_PACE = 0.7;
/** Log spread of a sub-movement's duration about players' median. */
const TIME_SPREAD = 0.25;
/** Small moves while otherwise still (per real second), by kind, and their size (radii, median). */
const TWITCH_RATE: Record<WaitKind, number> = { stay: 0.3, shift: 1, glide: 0.4, restless: 0 };
const TWITCH_SIZE = 1;
/** How far (radii) from where it rests a twitch goes before it heads back. */
const TWITCH_HOME = 1.5;
/** `restless`: pauses between bursts (real ms, median and log spread), and the number of moves in a burst. */
const PAUSE_MS = 220;
const PAUSE_SPREAD = 0.8;
const BURST_MOVES: readonly [number, number] = [2, 8];
/** How much (share per real second) the pauses grow, until how long (real ms) into the wait. */
const PAUSE_GROWTH = 0.25;
const PAUSE_GROWS_UNTIL = 8000;
/**
 * `restless`: a move's size (radii, median, by the player's `restSize`) in
 * scribbles and in loops, and its log spread; how far the heading turns
 * from move to move (radians, median and spread) in scribbles and loops,
 * and how often a scribble changes the way it turns; how much the moves bow
 * (share of their length, at a loop's turn) and overlap (share of their
 * time).
 */
const SCRIBBLE_SIZE = 1.8;
const LOOP_SIZE = 2.2;
const MOVE_SIZE_SPREAD = 0.4;
/** How far (radii, by the player's `restSize`) a burst wanders from where it rests before it heads back. */
const WANDER = 3.5;
const SCRIBBLE_TURN = (55 * Math.PI) / 180;
const LOOP_TURN = (80 * Math.PI) / 180;
const TURN_SPREAD = (25 * Math.PI) / 180;
const SCRIBBLE_FLIP = 0.3;
const BURST_BEND = 0.2;
const BURST_OVERLAP = 0.5;
/** How much faster overlapping moves go together than one alone (at most). */
const OVERLAP_SPEED = 1.25;
/**
 * The creep at rest (see `addCreep`): its size (px, standard deviation per
 * axis, by the player's `drift`), the real ms between its knots and over
 * which it fades in after the first move (players creep at about 0.065
 * px/ms, median, a fifth of the time).
 */
const CREEP = 15;
const CREEP_KNOT = 150;
const CREEP_FADE = 200;
/** Real ms over which the creep slows into a stop and picks up after it. */
const CREEP_EASE = 80;
/**
 * Spots to rest at are kept this many times the creep's size from the
 * area's edge, and at most this share of the radius of an area about a
 * near object.
 */
const CREEP_ROOM = 1;
const NEAR_ROOM = 0.4;
/** How much (px) the creep's room rounds the area's corners (see `smoothExcess`). */
const ROUNDING = 4;
/** The room kept by the moves after the first (times that of the first). */
const MOVE_ROOM = 2.5;
/** Real ms kept still at the end, before the last move. */
const END_STILL = 20;
/**
 * Quiet stretches this long (real ms) or more may stop dead (with the
 * player's `liftShare`), for a while (real ms, median and log spread) or
 * the whole stretch if shorter: players' longest stretch without any
 * motion is 150 ms in waits of 2 to 5 s, 300 in waits of 5 to 10 s, and
 * 800 and 2500 ms at the 90th percentile.
 */
const LIFT_FROM = 150;
const LIFT_MS = 350;
const LIFT_SPREAD = 0.9;
/**
 * Real ms over which the tremor comes back after the cursor stopped dead
 * (it starts again from where it stopped); stops end at least this long
 * before the wait does.
 */
export const STILL_BLEND = 100;

export interface WaitSpec {
  /** Where the wait starts (the object before leaves the cursor) and when it ends. */
  readonly from: State;
  readonly t1: number;
  /** Keys the randomness (the next object's index). */
  readonly key: number;
  /** Separates the draws of different waits keyed by the same object. */
  readonly stream: number;
  readonly area: Area;
  /** Where the first move heads (the anticipation), or null: a spot of its own near where it is. */
  readonly home: Vec | null;
  /** The wait's length (real ms) for choosing the kind, and the next object's distance (radii). */
  readonly lengthReal: number;
  readonly distanceR: number;
}

/** The draws of one wait, in a fixed order. */
interface Draws {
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

/** The kind of a wait of `lengthReal` ms before an object `distanceR` radii away, for the style's biases. */
export function waitKind(context: Context, spec: WaitSpec, u: number): WaitKind {
  let row = KIND_SHARE[0]![1];
  for (const [from, shares] of KIND_SHARE) if (spec.lengthReal >= from) row = shares;
  const shares = row[spec.distanceR < 2 ? 0 : spec.distanceR < 5 ? 1 : 2]!;
  const weights = shares.map((s, k) => s * Math.exp(context.style.waitBias[k]!));
  const total = weights.reduce((a, b) => a + b, 0);
  let x = u * total;
  for (let k = 0; k < weights.length; k++) {
    x -= weights[k]!;
    if (x < 0) return WAIT_KINDS[k]!;
  }
  return 'restless';
}

/** The wait from `spec.from.t` to `spec.t1`, one kind throughout (see the module's notes). */
export function planWait(context: Context, spec: WaitSpec): { piece: Piece; kind: WaitKind } {
  const { seed, rate, style, run } = context;
  const { from, t1, area } = spec;
  const R = run.radius;
  const r = waitDraws(seed, spec.key, spec.stream);
  const total = (t1 - from.t) / rate;
  const kind = waitKind(context, spec, r.draw());
  const p0 = from.p;
  const v0 = mul(from.v, rate);
  const inside = inArea(area, p0) ? p0 : towardsArea(area, area.anchor, p0);
  const end = total - END_STILL;
  // The first move at players' pace for its length; the later ones quicker.
  const pace = WAIT_PACE * style.moveTime;
  // Spots are kept clear of the area's edge by the creep's reach (in an
  // area within a disc, about a near object or a far one only a few radii
  // off, by part of its radius).
  const room = Math.min(
    CREEP_ROOM * CREEP * style.drift,
    area.disc ? NEAR_ROOM * area.disc.radius : Number.POSITIVE_INFINITY,
  );

  // The first move: where it heads and how long it takes.
  let first: Vec;
  let dur: number;
  if (kind === 'stay') {
    const coast =
      len(v0) > 1e-6 ? mul(unit(v0), Math.min(COAST_MOST * R, len(v0) * COAST_MS)) : [0, 0];
    first = settleSpot(area, inside, add(inside, coast as Vec), room);
    dur = Math.max(40, subMoveTime(len(sub(first, p0)), style.moveTime));
  } else {
    first = settleSpot(area, inside, spec.home ?? ownSpot(r, inside, R), room);
    const D = len(sub(first, p0));
    dur = subMoveTime(D, style.moveTime * Math.exp(TIME_SPREAD * r.normal()));
    // (Back from off the area first, it does not dawdle there.)
    if (kind === 'glide' && inside === p0) {
      const share = clamp(GLIDE_SHARE * Math.exp(GLIDE_SPREAD * r.normal()), 0.4, 1);
      dur = clamp(share * end, dur, GLIDE_LONGEST * dur);
    }
  }
  dur = Math.min(dur, Math.max(1, end));
  // Players' slow moves curve a little, either way (0.08 of their length,
  // median, as the best arc over the middle).
  const bend = kind === 'stay' ? 0 : FIRST_BEND * r.normal();
  const moves: SubMove[] = [{ t0: 0, dur, to: first, bend }];
  // Moves after the first keep further from the edge: arriving there at
  // speed, the creep would be squeezed out at the speed of the move.
  const moveRoom = MOVE_ROOM * room;
  if (kind === 'restless') restlessMoves(context, r, area, moves, end, moveRoom);
  else twitches(r, area, moves, end, TWITCH_RATE[kind] * style.activity, R, pace, moveRoom);

  const sampled = checked(p0, v0, moves, area, total, COAST_MOST * R);
  const lifted = liftSpans(r, sampled.moves, total, style.liftShare);
  const { xs, ys, count } = sampled;
  addCreep(r, sampled, area, lifted, CREEP * style.drift);
  const still = lifted.map(([a, b]): [number, number] => [from.t + a * rate, from.t + b * rate]);
  const at = (time: number): Vec => {
    const x = clamp((time - from.t) / rate / STEP, 0, count);
    const j = Math.min(count - 1, Math.floor(x));
    const w = x - j;
    return [xs[j]! + (xs[j + 1]! - xs[j]!) * w, ys[j]! + (ys[j + 1]! - ys[j]!) * w];
  };
  return { piece: { t0: from.t, t1, at, waiting: true, still }, kind };
}

/** A spot of its own to go to (nothing to anticipate): a couple of radii off, towards the middle of the area. */
function ownSpot(r: Draws, p: Vec, R: number): Vec {
  const angle = r.draw() * TAU;
  return add(p, rotate([r.lognormal(1.5 * R, 0.5), 0], angle));
}

/** Small moves now and then while otherwise still, after the first move, at `rate` a second. */
function twitches(
  r: Draws,
  area: Area,
  moves: SubMove[],
  end: number,
  rate: number,
  R: number,
  pace: number,
  room: number,
): void {
  if (!(rate > 0)) return;
  const rest = moves[0]!.to;
  let at = moves[0]!.t0 + moves[0]!.dur;
  let p = rest;
  for (;;) {
    at += (-Math.log(1 - r.draw()) / rate) * 1000;
    const size = r.lognormal(TWITCH_SIZE * R, 0.5);
    // Away at random, or back towards the rest spot once far from it.
    const back = len(sub(p, rest)) > TWITCH_HOME * R;
    const dir = back ? unit(sub(rest, p)) : rotate([1, 0], r.draw() * TAU);
    const to = settleSpot(area, p, add(p, mul(dir, size)), room);
    const dur = subMoveTime(len(sub(to, p)), pace * Math.exp(TIME_SPREAD * r.normal()));
    const bend = 0.15 * r.normal();
    if (at + dur > end) return;
    moves.push({ t0: at, dur, to, bend });
    at += dur;
    p = to;
  }
}

/**
 * `restless`: after the first move, bursts of curving moves around where it
 * got to, with pauses. In a burst the heading turns from move to move, now
 * one way now the other (scribbles) or, for players who circle, one way
 * round (loops); the moves bow the way they turn and overlap by half, so
 * the path curves on without corners and the speed never drops to rest
 * within a burst.
 */
function restlessMoves(
  context: Context,
  r: Draws,
  area: Area,
  moves: SubMove[],
  end: number,
  room: number,
): void {
  const { style, run } = context;
  const R = run.radius;
  const pace = WAIT_PACE * style.moveTime;
  let rest = moves[0]!.to;
  let p = rest;
  let at = moves[0]!.t0 + moves[0]!.dur;
  let heading = r.draw() * TAU;
  for (let guard = 0; guard < 400; guard++) {
    // Pauses grow as the wait goes on (players are less active after the
    // first half second, and keep still longer in long waits).
    const grow = 1 + (PAUSE_GROWTH * Math.min(at, PAUSE_GROWS_UNTIL)) / 1000;
    at += r.lognormal((PAUSE_MS * grow) / style.activity, PAUSE_SPREAD);
    const looping = r.draw() < style.circleShare;
    const way = looping ? (style.circleCcw ? -1 : 1) : r.draw() < 0.5 ? -1 : 1;
    const n = BURST_MOVES[0] + Math.floor(r.draw() * (BURST_MOVES[1] - BURST_MOVES[0] + 1));
    const size = (looping ? LOOP_SIZE : SCRIBBLE_SIZE) * R * style.restSize;
    const burst: SubMove[] = [];
    let sign = way;
    let t = at;
    for (let j = 0; j < n; j++) {
      // Scribbles change the way they turn now and then; loops keep it.
      if (!looping && r.draw() < SCRIBBLE_FLIP) sign = -sign;
      const turn =
        sign * Math.max(0, (looping ? LOOP_TURN : SCRIBBLE_TURN) + TURN_SPREAD * r.normal());
      heading += turn;
      // Wandering off, it heads back towards where it rests.
      const off = sub(rest, p);
      if (len(off) > WANDER * R * style.restSize) {
        const back = Math.atan2(off[1], off[0]);
        heading = back + 0.5 * Math.atan2(Math.sin(heading - back), Math.cos(heading - back));
      }
      const step = r.lognormal(size, MOVE_SIZE_SPREAD);
      const to = settleSpot(area, p, add(p, rotate([step, 0], heading)), room);
      const bend = sign * BURST_BEND * Math.min(1, Math.abs(turn) / LOOP_TURN);
      // Timed for its path (bowing, and overlapping the next) rather than its chord.
      const path = len(sub(to, p)) * (1 + 1.5 * Math.abs(bend)) * OVERLAP_SPEED;
      const dur = subMoveTime(path, pace * Math.exp(TIME_SPREAD * r.normal()));
      burst.push({ t0: t, dur, to, bend });
      t += dur * (1 - BURST_OVERLAP);
      p = to;
    }
    const last = burst[burst.length - 1]!;
    if (last.t0 + last.dur > end) return;
    moves.push(...burst);
    at = last.t0 + last.dur;
    // The spot it rests about wanders now and then.
    if (r.draw() < 0.3) rest = p;
  }
}

/**
 * Where a move from `from` towards `target` ends: as far along as the area
 * allows, then in from its edge by `wanted` px (towards its anchor), or by
 * as much as the area has room for.
 */
function settleSpot(area: Area, from: Vec, target: Vec, wanted: number): Vec {
  const q = towardsArea(area, from, target);
  // An area too small about its anchor keeps less room.
  const room = Math.min(wanted, 0.5 * Math.max(0, -excess(area, area.anchor)));
  if (inArea(area, q, room) || !inArea(area, area.anchor, room)) return q;
  let lo = 0;
  let hi = 1;
  for (let j = 0; j < 24; j++) {
    const mid = (lo + hi) / 2;
    if (inArea(area, add(q, mul(sub(area.anchor, q), mid)), room)) hi = mid;
    else lo = mid;
  }
  return add(q, mul(sub(area.anchor, q), hi));
}

/**
 * The path of `moves` from `p0` at `v0` sampled every `STEP` real ms for
 * `total` ms, kept in `area`: the first move may start outside it (or
 * carry the cursor on a little), but never further out than it started;
 * after that every sample is inside. Where it is not, the moves are made
 * simpler until it is: no overlaps and bows, less of the speed carried
 * on, the first move only, and last a straight move into the area.
 */
function checked(
  p0: Vec,
  v0: Vec,
  moves: readonly SubMove[],
  area: Area,
  total: number,
  carryMost: number,
): { xs: Float64Array; ys: Float64Array; count: number; moves: readonly SubMove[] } {
  const count = Math.max(1, Math.ceil(total / STEP));
  const outside = Math.max(0, excess(area, p0));
  const plain = (list: readonly SubMove[]): SubMove[] => {
    const out: SubMove[] = [];
    let t = 0;
    for (const m of list) {
      const t0 = Math.max(m.t0, t);
      out.push({ ...m, t0, bend: 0 });
      t = t0 + m.dur;
    }
    return out.filter((m) => m.t0 + m.dur <= total);
  };
  const first = moves[0]!;
  const tries: [Vec, readonly SubMove[]][] = [
    [v0, moves],
    [v0, plain(moves)],
    [mul(v0, 0.5), plain(moves)],
    [mul(v0, 0.25), [first]],
    [[0, 0], [first]],
  ];
  for (const [v, list] of tries) {
    const path = subMovePath(p0, v, list, carryMost);
    const firstEnd = list[0]!.t0 + list[0]!.dur;
    const xs = new Float64Array(count + 1);
    const ys = new Float64Array(count + 1);
    let ok = true;
    let last = outside;
    for (let j = 0; j <= count && ok; j++) {
      const s = Math.min(total, j * STEP);
      const p = path(s);
      xs[j] = p[0];
      ys[j] = p[1];
      // Off the area at first, it only ever gets back towards it.
      const e = excess(area, p);
      if (e > (s <= firstEnd ? Math.max(0, Math.min(outside, last)) : 0) + 1e-6) ok = false;
      last = e;
    }
    if (ok) return { xs, ys, count, moves: list };
  }
  // A straight move into the area from where it is (never further out on the way).
  const list = [{ ...first, bend: 0 }];
  const path = subMovePath(p0, [0, 0], list, carryMost);
  const xs = new Float64Array(count + 1);
  const ys = new Float64Array(count + 1);
  for (let j = 0; j <= count; j++) {
    const p = path(Math.min(total, j * STEP));
    xs[j] = p[0];
    ys[j] = p[1];
  }
  return { xs, ys, count, moves: list };
}

/**
 * The slow creep of a hand at rest, added to the sampled path: a smooth
 * wander (a cubic B-spline through knots `CREEP_KNOT` ms apart, `size` px
 * from where the path is, standard deviation per axis) that pauses where
 * the cursor stops dead (`lifted`) and fades in after the first move. Kept
 * in the area: never further than the edge, shrinking softly towards it.
 */
function addCreep(
  r: Draws,
  sampled: { xs: Float64Array; ys: Float64Array; count: number; moves: readonly SubMove[] },
  area: Area,
  lifted: readonly (readonly [number, number])[],
  size: number,
): void {
  const { xs, ys, count, moves } = sampled;
  const first = moves[0]!;
  const firstEnd = first.t0 + first.dur;
  // Time that runs only outside the stops, slowing smoothly into each and
  // speeding up out of it (on the sample grid).
  const rateAt = (s: number): number => {
    let rate = 1;
    for (const [a, b] of lifted) {
      if (s >= a && s <= b) return 0;
      const away = s < a ? (a - s) / CREEP_EASE : (s - b) / CREEP_EASE;
      const u = Math.min(1, away);
      rate = Math.min(rate, u * u * (3 - 2 * u));
    }
    return rate;
  };
  const clock = new Float64Array(count + 1);
  for (let j = 1; j <= count; j++) clock[j] = clock[j - 1]! + STEP * rateAt((j - 0.5) * STEP);
  const creepTime = (s: number): number =>
    clock[Math.min(count, Math.max(0, Math.round(s / STEP)))]!;
  const knots = Math.ceil(creepTime(count * STEP) / CREEP_KNOT) + 4;
  const fadeFrom = creepTime(firstEnd);
  const ox: number[] = [0, 0];
  const oy: number[] = [0, 0];
  for (let k = 2; k < knots; k++) {
    ox.push(size * r.normal());
    oy.push(size * r.normal());
  }
  const spline = (o: readonly number[], u: number): number => {
    const k = Math.floor(u);
    const f = u - k;
    const at = (j: number): number => o[Math.min(o.length - 1, Math.max(0, j))]!;
    const b0 = (1 - f) ** 3 / 6;
    const b1 = (3 * f ** 3 - 6 * f ** 2 + 4) / 6;
    const b2 = (-3 * f ** 3 + 3 * f ** 2 + 3 * f + 1) / 6;
    const b3 = f ** 3 / 6;
    return b0 * at(k - 1) + b1 * at(k) + b2 * at(k + 1) + b3 * at(k + 2);
  };
  for (let j = 0; j <= count; j++) {
    const s = j * STEP;
    const t = creepTime(s);
    const fade = clamp((t - fadeFrom) / CREEP_FADE, 0, 1);
    const p: Vec = [xs[j]!, ys[j]!];
    const w = fade * fade * (3 - 2 * fade);
    if (w <= 0) continue;
    const u = t / CREEP_KNOT + 1;
    const o = mul([spline(ox, u), spline(oy, u)], w);
    // Never past the edge, and softly (a hard stop there would jerk): at
    // most the distance to the edge, shrinking the more it would go.
    const reach = Math.max(0, -smoothExcess(area, p) - 1);
    const away = len(o);
    const kept = away > 1e-9 && reach > 0 ? (reach * Math.tanh(away / reach)) / away : 0;
    const q = towardsArea(area, p, add(p, mul(o, kept)));
    xs[j] = q[0];
    ys[j] = q[1];
  }
}

/**
 * `excess` with the corners rounded (a smooth maximum over the edges, never
 * below the plain one): the creep's room changes smoothly where the
 * nearest edge changes.
 */
function smoothExcess(area: Area, p: Vec): number {
  const most = excess(area, p);
  let sum = 0;
  for (const [n, c] of area.planes) sum += Math.exp((dot(n, p) - c - most) / ROUNDING);
  if (area.disc) {
    sum += Math.exp((len(sub(p, area.disc.centre)) - area.disc.radius - most) / ROUNDING);
  }
  return most + ROUNDING * Math.log(sum);
}

/** How far (px) `p` lies outside `area` (negative inside). */
function excess(area: Area, p: Vec): number {
  let most = Number.NEGATIVE_INFINITY;
  for (const [n, c] of area.planes) most = Math.max(most, dot(n, p) - c);
  if (area.disc) most = Math.max(most, len(sub(p, area.disc.centre)) - area.disc.radius);
  return most;
}

/**
 * Spans (real ms since the start) in which the cursor stops dead: quiet
 * stretches between moves of `LIFT_FROM` ms or more, each with chance
 * `share`, ending `STILL_BLEND` ms before the wait does.
 */
function liftSpans(
  r: Draws,
  moves: readonly SubMove[],
  total: number,
  share: number,
): [number, number][] {
  const spans: [number, number][] = [];
  const last = total - STILL_BLEND;
  let free = 0;
  const ends = [
    ...moves.map((m): [number, number] => [m.t0, m.t0 + m.dur]),
    [total, total] as [number, number],
  ];
  ends.sort((a, b) => a[0] - b[0]);
  for (const [start, stop] of ends) {
    // On whole samples (the path is exactly still between them).
    const a = Math.ceil(free / STEP) * STEP;
    const b = Math.floor(Math.min(start, last) / STEP) * STEP;
    if (b - a >= LIFT_FROM && r.draw() < share) {
      // Part of the stretch, at random within it.
      const length = Math.min(b - a, Math.max(LIFT_FROM, r.lognormal(LIFT_MS, LIFT_SPREAD)));
      const from = a + Math.floor((r.draw() * (b - a - length)) / STEP) * STEP;
      spans.push([from, Math.min(b, from + Math.round(length / STEP) * STEP)]);
    }
    free = Math.max(free, stop);
  }
  return spans;
}
