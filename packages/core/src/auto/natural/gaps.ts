/**
 * How the natural cursor gets from where an object leaves it to the next
 * press.
 *
 * Measured on top players (real time):
 *
 * - Up to about 220 ms the cursor flows from hit to hit in one move.
 * - Longer gaps: it carries on from the hit into a wait of one kind (see
 *   `waits/plan.ts`), then makes the last move to the object: fastest at about
 *   0.4 of it, inside the circle for about 0.4 of the gap before the press
 *   (at most about 170 ms); the last move takes about 260 ms from its onset.
 * - While waiting, many get part of the way towards the next object, also
 *   before it appears: 43 % of the way when it appears (median; 22 % and
 *   62 % at the quartiles). That anticipation comes from the rhythm and
 *   from knowing the map, not from seeing the object: its direction is off
 *   by about 20 degrees (median), and the direction changes visibly once
 *   the object is there.
 *
 * Before an object appears, the cursor here heads for a guess of where it
 * is (its direction and distance off at random), and never gets more than
 * `NaturalTuning.progressCap` of the way from where the object before left
 * it (0.6 by default; players get at most 0.53 of the way, median, and
 * 0.89 at the 90th percentile); it corrects towards the object `REACTION`
 * ms after it appears. An object already near the cursor (within
 * `CAP_FROM` radii) is not moved away from further than
 * `NaturalTuning.nearAway` radii (none by default), and one a few radii
 * off only a little more (see `waitTowards`).
 *
 * Every move's shape comes from the velocities at its ends: no bow or turn
 * is added (players' jumps run close to straight, curving slightly and
 * irregularly, see `jitter.ts`), unless `NaturalTuning.jumpArc` asks for
 * irregular arcs on the flowing moves.
 */

import { clamp, lerp } from '../../math.ts';
import { farArea, nearArea, openArea } from './area.ts';
import type { Area } from './area.ts';
import { streamShare } from './flow.ts';
import { table } from './interpolate.ts';
import { add, len, mul, rotate, sub, unit } from './geometry.ts';
import { hermiteMove, stateOf } from './pieces.ts';
import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH, inPlayfield } from './playfield.ts';
import { P_WARP, P_DWELL, P_GUESS, gauss, gauss2, naturalRandom } from './random.ts';
import { moveTime } from './submoves.ts';
import { planWait } from './waits/plan.ts';
import type { Context, Piece, State, Vec } from './types.ts';

/** Longest gap (real ms) moved in one flowing move. */
const SINGLE_MOVE = 220;
/** Real ms after an object appears before the cursor corrects towards it. */
const REACTION = 120;
/**
 * Arcs on flowing moves (`NaturalTuning.jumpArc` 1): their standard
 * deviation as a share of the way (players' median arc is 0.034 of the
 * way, some of it from the velocities at the ends), and the share of the
 * arc of the move before taken off (players' arcs alternate a little: a
 * correlation of -0.2 from one jump to the next).
 */
const ARC_SPREAD = 0.04;
const ARC_BACK = 0.4;
/**
 * Ways shorter than `SLOW_WAY_UNTIL` radii (blended in over the radius
 * below) are moved slowly, over up to `SLOW_MOVE_LONGEST` real ms.
 */
const SLOW_WAY_UNTIL = 4;
const SLOW_MOVE_LONGEST = 700;
/** How far (share of the way) inside the cap the anticipation heads at most. */
const HOME_MARGIN = 0.04;
/** The cap holds for objects at least this many radii from where the cursor was left. */
const CAP_FROM = 2;
/** Objects closer than this many radii keep the cursor from wandering far off (see `waitTowards`). */
const BOUND_UNTIL = 4;
/** Standard deviation (radians) of the guessed direction. */
const GUESS_ANGLE = (24 * Math.PI) / 180;
/** Standard deviation of the guessed distance (log). */
const GUESS_DISTANCE = 0.25;
/** A wait shorter than this (real ms) is left out: the last move starts at once. */
const SHORTEST_WAIT = 60;
/**
 * Spread (standard deviation) of a flowing move's time warp from move to
 * move: players' fastest point lies at 0.25 to 0.75 of the move (10th to
 * 90th percentile), at 0.44 to 0.57 on average per player.
 */
const WARP_SPREAD = 0.2;
/**
 * By a near object, where the first move of a wait heads: the share of
 * the distance from the object it ends at (range), and how far round the
 * object from where it was left (radians, standard deviation).
 */
const NEAR_SHARE: readonly [number, number] = [0.3, 0.9];
const NEAR_ANGLE = (70 * Math.PI) / 180;

export interface Gap {
  /** Where and when the object before leaves the cursor. */
  readonly exit: State;
  /** Where and when the cursor has to be (the press, or a spinner's start). */
  readonly hit: State;
  /** The object's centre and when it appears. */
  readonly centre: Vec;
  readonly appear: number;
  /** Keys the randomness (the object's beatmap index). */
  readonly key: number;
  /**
   * Share of the asked-for arc (`NaturalTuning.jumpArc`) the move may take:
   * less where either end turns back, so that a back-and-forth jump keeps
   * a sharp cusp. 1 when left out.
   */
  readonly arcRoom?: number;
}

/** The pieces that take the cursor through a gap, in order, from `gap.exit.t` to `gap.hit.t`. */
export function planGap(context: Context, gap: Gap): Piece[] {
  const { run, seed, rate } = context;
  const R = run.radius;
  const { exit, hit, key } = gap;
  const g = hit.t - exit.t;
  if (!(g > 0)) return [];
  const gReal = g / rate;
  const D0 = len(sub(hit.p, exit.p));
  if (gReal <= SINGLE_MOVE) {
    const speedLength = (len(exit.v) + len(hit.v)) * g;
    // In a stream the moves join into one smooth curve (see `streamShare`).
    const jump = 1 - streamShare(gReal, D0 / R);
    // Where the move is fastest varies from move to move and player to player.
    const warp = clamp(
      jump *
        (0.15 / (1 + (speedLength / (D0 + 1)) ** 2) +
          context.style.warpShift +
          WARP_SPREAD * gauss(seed, key, P_WARP, 5)),
      -0.6,
      0.6,
    );
    const shape = { warp, tangentCap: D0 + 0.5 * R };
    const arc = context.tuning.jumpArc * jump * (gap.arcRoom ?? 1);
    if (!(arc > 0)) return [hermiteMove(exit, hit, shape)];
    // Irregular arcs: to either side at random, a little against the move before.
    const bend =
      arc * ARC_SPREAD * (gauss(seed, key, P_WARP, 7) - ARC_BACK * gauss(seed, key - 1, P_WARP, 7));
    const straight = hermiteMove(exit, hit, shape);
    // The whole bow, at the middle (by time): `bend` across the way.
    const across: Vec = [(exit.p[1] - hit.p[1]) * bend, (hit.p[0] - exit.p[0]) * bend];
    const room = bowRoom((u) => straight.at(exit.t + u * g), across);
    return [hermiteMove(exit, hit, { ...shape, bend: bend * room })];
  }
  const pieces: Piece[] = [];
  // A short way with time to spare is taken slowly over most of the gap
  // (players are half way at 0.39 of it, median, on ways of 0.5 to 3 radii
  // and gaps of 250 ms or more).
  const shortWay = clamp((SLOW_WAY_UNTIL * R - D0) / R, 0, 1);
  const dwellWanted = Math.min(0.2 * gReal, 90) * rate;
  const moveWanted = Math.min(0.75 * gReal, lerp(240, SLOW_MOVE_LONGEST, shortWay)) * rate;
  const known = gap.appear + REACTION * rate;
  let tm = Math.max(exit.t, hit.t - dwellWanted - moveWanted);
  if (known > exit.t) tm = Math.max(tm, Math.min(known, hit.t - 130 * rate), gap.appear);
  // From off the playfield (a slider ending off it), a wait too short to
  // come back unhurried is left out: the last move takes the cursor on
  // from there in all the time there is.
  const off = len(sub(inPlayfield(exit.p), exit.p));
  if (off > 0.5 && tm - exit.t < moveTime(off) * rate) tm = exit.t;
  if (tm - exit.t < SHORTEST_WAIT * rate) tm = exit.t;
  const available = hit.t - tm;
  const dwell = clamp(available - moveWanted, Math.min(30 * rate, available / 4), dwellWanted);
  let from: State = exit;
  if (tm > exit.t) {
    const waiting = waitTowards(context, gap, tm, known);
    pieces.push(waiting);
    from = stateOf(waiting, tm);
  }
  // The last move, to a spot near the press, then settling onto it. Players
  // creep on in the direction they came from (the direction hardly turns in
  // the last 30 % of a move): the spot is a little short of the press.
  const way = unit(sub(hit.p, from.p));
  const [short, aside] = gauss2(seed, key, P_DWELL);
  const settle = add(
    mul(way, -Math.abs(short) * 0.06 * R),
    mul([-way[1], way[0]], aside * 0.02 * R),
  );
  const arrival: State = { t: hit.t - dwell, p: add(hit.p, settle), v: [0, 0] };
  const distance = len(sub(arrival.p, from.p));
  pieces.push(hermiteMove(from, arrival, { warp: 0.3, tangentCap: distance + 0.5 * R }));
  pieces.push(hermiteMove(arrival, hit, { warp: 0, tangentCap: 0.5 * R }));
  return pieces;
}

/**
 * Waiting from the exit until `tm` (see `planWait`), in the area allowed
 * (see `area.ts`) and heading first for the anticipation (a guess of the
 * object until it is known at `known`).
 *
 * Whether the object is near is judged from where the object before left
 * the cursor (a circle's press, a slider's end) and from that point pulled
 * into the playfield (from where the cap of a far object counts): a slider
 * may end off the playfield beside an object either on it or off it.
 */
function waitTowards(context: Context, gap: Gap, tm: number, known: number): Piece {
  const { run, seed, rate } = context;
  const R = run.radius;
  const { key, exit } = gap;
  const origin = inPlayfield(exit.p);
  const distance = len(sub(gap.centre, origin));
  const nearest = Math.min(len(sub(gap.centre, exit.p)), distance);
  let area: Area;
  let home: Vec;
  if (nearest < CAP_FROM * R) {
    const away = context.tuning.nearAway * R;
    // (Left off the playfield, it counts from where it comes back on.)
    area = nearArea(gap.centre, Math.max(nearest, 0.5 * R) + away);
    // Anywhere about the object no further than it was left (players move
    // around a near object as much as a far one, 2 radii and more), or as
    // much further as the tuning allows.
    const share = lerp(NEAR_SHARE[0], NEAR_SHARE[1], naturalRandom(seed, key, P_GUESS, 10));
    const angle = NEAR_ANGLE * gauss(seed, key, P_GUESS, 2);
    home = add(gap.centre, mul(rotate(sub(exit.p, gap.centre), angle), share));
    if (away > 0) {
      // Sometimes away from the object and back, mostly a little.
      const out = away * naturalRandom(seed, key, P_GUESS, 11) ** 2;
      const from = sub(home, gap.centre);
      home = add(gap.centre, mul(len(from) > 1e-6 ? unit(from) : [1, 0], len(from) + out));
    }
  } else {
    const cap = context.tuning.progressCap;
    // Within a few radii: no further away than it was left (counted as for
    // a near object), give or take what a near object allows, with more
    // freedom the further the object is, none left at `BOUND_UNTIL`. The
    // bound meets the near one at `CAP_FROM`, so a cursor left just past it
    // does not wander off from an object that is near in effect.
    let reach = Infinity;
    const past = nearest - CAP_FROM * R;
    const span = (BOUND_UNTIL - CAP_FROM) * R;
    if (past < span) {
      const freedom = past / (1 - past / span);
      reach = nearest + Math.max(context.tuning.nearAway * R, freedom);
    }
    area = farArea(origin, gap.centre, cap, reach);
    const share = Math.min(cap - HOME_MARGIN, anticipation(naturalRandom(seed, key, P_GUESS, 10)));
    let off = 0;
    let far = 1;
    if (known > exit.t) {
      // Not seen yet: a guess, off in direction and distance.
      off = GUESS_ANGLE * gauss(seed, key, P_GUESS, 0);
      far = Math.exp(GUESS_DISTANCE * gauss(seed, key, P_GUESS, 1));
    }
    // `share` is players' progress (by the distance left): the point that
    // much nearer the object, seen from the object `off` to one side.
    home = add(gap.hit.p, mul(rotate(sub(origin, gap.hit.p), off), 1 - share * far));
  }
  const lengthReal = (gap.appear > exit.t ? gap.appear - exit.t : tm - exit.t) / rate;
  return planWait(context, {
    from: exit,
    t1: tm,
    key,
    stream: 0,
    area,
    home,
    lengthReal,
    distanceR: nearest / R,
  }).piece;
}

/**
 * The progress towards the next object it heads for, as a share of the
 * way, for a uniform draw `u`: the most of the way players get before it
 * appears (0.12, 0.32, 0.53, 0.75 and 0.89 at the 10th, 25th, 50th, 75th
 * and 90th percentiles), held under the cap by the caller.
 */
function anticipation(u: number): number {
  return table(
    [
      [0, -0.1],
      [0.1, 0.12],
      [0.25, 0.32],
      [0.5, 0.53],
      [0.75, 0.75],
      [1, 0.95],
    ],
    u,
  );
}

/** Points along a move where `bowRoom` checks the bow. */
const BOW_CHECKS = 32;

/**
 * The share (0 to 1) of a bow that keeps a move (`at`, by the share of its
 * time; `across` the bow at the middle, see `hermiteMove`) within the
 * playfield everywhere along it, which leaves the edge margin for the
 * hand's wobble on top (it follows the path's direction, so a bowed path
 * near an edge wobbles towards it). Where the move runs off the playfield
 * already (a fast end overshooting), the bow may not take it further off
 * than it is.
 */
function bowRoom(at: (u: number) => Vec, across: Vec): number {
  let room = 1;
  const limits = [PLAYFIELD_WIDTH, PLAYFIELD_HEIGHT];
  for (let j = 1; j < BOW_CHECKS; j++) {
    const u = j / BOW_CHECKS;
    const p = at(u);
    const share = 64 * (u * (1 - u)) ** 3;
    for (const axis of [0, 1]) {
      const o = across[axis]! * share;
      const lo = Math.min(0, p[axis]!);
      const hi = Math.max(limits[axis]!, p[axis]!);
      if (o > 0) room = Math.min(room, (hi - p[axis]!) / o);
      else if (o < 0) room = Math.min(room, (lo - p[axis]!) / o);
    }
  }
  return clamp(room, 0, 1);
}

/** Resting after the last object: a wait (see `planWait`) of `duration` ms. */
export function planRest(context: Context, exit: State, duration: number, key: number): Piece[] {
  return [
    planWait(context, {
      from: exit,
      t1: exit.t + Math.max(duration, context.rate),
      key,
      // Its own draws: the wait before the same object uses stream 0.
      stream: 1,
      area: openArea(),
      home: null,
      lengthReal: duration / context.rate,
      distanceR: Number.POSITIVE_INFINITY,
    }).piece,
  ];
}
