/**
 * How the natural cursor gets from where an object leaves it to the next
 * press.
 *
 * Measured on top players (real time):
 *
 * - Up to about 220 ms the cursor flows from hit to hit in one move.
 * - Longer gaps: it leaves quickly (15 % of the way after about a fifth of
 *   the gap, at most about 180 ms), is fastest at about 0.4 of the move,
 *   and is inside the circle for about 0.4 of the gap before the press (at
 *   most about 170 ms); the last move takes about 260 ms from its onset.
 *   Paths bow by about 0.043 of their length (median), more on slow moves.
 * - While waiting, the cursor wanders (25 to 50 px root mean square) and
 *   drifts part of the way towards the next object, also before it appears:
 *   26 % of the way when it appears (median), more the longer the wait. In
 *   a long wait it sets off soon after it is let go (about 23 % of the way
 *   after 300 ms, 30 % after 600 ms) and then rests there, even through
 *   waits of several seconds (about 40 % when the object appears). That
 *   anticipation comes from the rhythm and from knowing the map, not from
 *   seeing the object: its direction is off by about 20 degrees (median),
 *   it is slower than the move after the object appears (about half the
 *   speed), and the direction changes visibly once the object is there.
 *
 * Before an object appears, the cursor here only drifts towards a guess of
 * where it is (its direction and distance off at random), at most
 * `GUESS_SHARE` of the way, and with the wander never more than
 * `PROGRESS_CAP` of the way from where the object before left it (players:
 * 0.69 at the 90th percentile); it corrects towards the object `REACTION`
 * ms after it appears. An object already near the cursor (within
 * `CAP_FROM` radii) is not held off: the cursor rests there, with less
 * wander the nearer it is.
 */

import { clamp } from '../../math.ts';
import { table } from './interpolate.ts';
import { add, angleBetween, capLength, cross, len, mul, rotate, sub, unit } from './geometry.ts';
import { drift, hermiteMove, stateOf, wander, withinPlayfield } from './pieces.ts';
import type { DriftSpec } from './pieces.ts';
import { P_BOW, P_DWELL, P_GUESS, P_REST, gauss, gauss2, naturalRandom } from './random.ts';
import type { Context, Piece, State, Vec } from './types.ts';

/** Longest gap (real ms) moved in one flowing move. */
const SINGLE_MOVE = 220;
/** Real ms after an object appears before the cursor corrects towards it. */
const REACTION = 120;
/** Most of the way (share) the cursor drifts towards an object, seen or guessed. */
const GUESS_SHARE = 0.55;
/** Most of the way (share) the cursor gets towards an object before it may correct. */
const PROGRESS_CAP = 0.6;
/** The cap holds for objects at least this many radii from where the cursor was left. */
const CAP_FROM = 2;
/** Standard deviation (radians) of the guessed direction. */
const GUESS_ANGLE = (24 * Math.PI) / 180;
/** Standard deviation of the guessed distance (log). */
const GUESS_DISTANCE = 0.25;
/** Time constant (real ms) of a drift. */
const DRIFT_TAU = 110;
/**
 * Flowing moves: the share kept of the end tangents' parts across the move,
 * and how late the turn into the hit comes (players' direction hardly turns
 * in the last 30 % of a move: about 10 degrees). The end tangent's part
 * across the move is weighted by `u^24` (`MoveShape.turnNearEnd`): 0.1 % at
 * three quarters of the time, 8 % at 90 %, 29 % at 95 %, so the turn falls
 * in the last few percent; with it the last 30 % turn 6 to 20 degrees on
 * fast jumps (players 7 to 12).
 */
const ACROSS_KEPT = 0.75;
const TURN_NEAR_END = 24;
/**
 * The side a move bows to, against the objects on either side of it.
 * When the object before and the object after lie on the same side of the
 * move, players mostly bow away from both, like a curve through the three
 * (by the move's length in radii: about 0.7 on short moves, 0.57 at 5.5 R,
 * half from 8 R on; 0.9 on short fast moves that carry on roughly the way
 * they came, a curving stream). When they lie on opposite sides, players
 * pick either side about evenly, slightly more often away from the object
 * after; the same share is used when there is no object before, or it lies
 * on the line of the move.
 */
const BOW_AWAY_SAME_SIDE: readonly [number, number][] = [
  [3, 0.69],
  [5.5, 0.57],
  [8, 0.5],
];
const BOW_AWAY_CURVE: readonly [number, number][] = [
  [3, 0.9],
  [5, 0.56],
  [8, 0.5],
];
const BOW_TOWARD_NEXT = 0.47;
/** A move "carries on" when it turns less than this (degrees) from the way in, within this time (real ms). */
const CURVE_TURN = 60;
const CURVE_TIME = 150;
/** How soon a flowing move leaves its way in (see `MoveShape.turnNearStart`), by its length in radii. */
const STRAIGHT_START: readonly [number, number][] = [
  [2, 2],
  [6, 6],
];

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
  /** Where the object before the move's start ends, and where the object after starts (the sides a move bows to), if any. */
  readonly before: Vec | null;
  readonly after: Vec | null;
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
    const warp = 0.28 / (1 + (speedLength / (D0 + 1)) ** 2);
    return [
      hermiteMove(exit, hit, {
        warp,
        bend: bend(context, gap, gReal),
        tangentCap: D0 + 0.5 * R,
        // Players run nearly straight between close hits and turn at them.
        across: ACROSS_KEPT,
        turnNearEnd: TURN_NEAR_END,
        // Big jumps leave nearly straight for the target (the way in is not
        // carried on): players' paths bulge evenly, peaking mid-move.
        turnNearStart: table(STRAIGHT_START, D0 / R),
      }),
    ];
  }
  const pieces: Piece[] = [];
  // Coasting to rest (within half a radius), then on.
  const coast = clamp(0.05 * gReal, 10, 40) * rate;
  const coastEnd: State = {
    t: exit.t + coast,
    p: add(exit.p, capLength(mul(exit.v, 0.5 * coast), 0.5 * R)),
    v: [0, 0],
  };
  pieces.push(hermiteMove(exit, coastEnd, { warp: 0, bend: 0, tangentCap: R }));
  const ts = coastEnd.t;
  const dwellWanted = Math.min(0.2 * gReal, 90) * rate;
  const moveWanted = Math.min(0.75 * gReal, 240) * rate;
  const known = gap.appear + REACTION * rate;
  let tm = Math.max(ts, hit.t - dwellWanted - moveWanted);
  if (known > ts) tm = Math.max(tm, Math.min(known, hit.t - 130 * rate), gap.appear);
  const available = hit.t - tm;
  const dwell = clamp(available - moveWanted, Math.min(30 * rate, available / 4), dwellWanted);
  let from: State = coastEnd;
  if (tm - ts > 1) {
    const driftPiece = waitTowards(context, gap, coastEnd, tm, known);
    pieces.push(driftPiece);
    from = stateOf(driftPiece, tm);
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
  pieces.push(
    hermiteMove(from, arrival, {
      warp: 0.3,
      bend: bend(context, gap, gReal),
      tangentCap: distance + 0.5 * R,
    }),
  );
  pieces.push(hermiteMove(arrival, hit, { warp: 0, bend: 0, tangentCap: 0.5 * R }));
  return pieces;
}

/**
 * Waiting from `start` (at rest) until `tm`: drifting part of the way
 * towards the object, a guess of it until it is known (`known`), with a
 * wander.
 */
function waitTowards(context: Context, gap: Gap, start: State, tm: number, known: number): Piece {
  const { run, seed, rate } = context;
  const R = run.radius;
  const { key } = gap;
  const waitReal = (tm - start.t) / rate;
  // From the playfield's edge when it starts off the playfield (a slider
  // ending off it): the goals stay within reach of the playfield.
  const home = withinPlayfield(start.p);
  const toward = sub(gap.hit.p, home);
  const D = len(toward);
  const spread = clamp(Math.exp(0.35 * gauss(seed, key, P_GUESS, 2)), 0.5, 1.6);
  const share = Math.min(GUESS_SHARE, 0.6 * (1 - Math.exp(-waitReal / 250)) * spread);
  const trueGoal = add(home, mul(toward, share));
  let goal: (time: number) => Vec = () => trueGoal;
  if (known > start.t) {
    // Not seen yet: a guess, off in direction and distance.
    const angle = GUESS_ANGLE * gauss(seed, key, P_GUESS, 0);
    const far = Math.exp(GUESS_DISTANCE * gauss(seed, key, P_GUESS, 1));
    const guessShare = Math.min(GUESS_SHARE, share * far);
    const guess = add(home, mul(rotate(unit(toward), angle), D * guessShare));
    const blend = 150 * rate;
    goal = (time) => {
      const v = clamp((time - known) / blend, 0, 1);
      const s = v * v * (3 - 2 * v);
      return add(guess, mul(sub(trueGoal, guess), s));
    };
  }
  // Measured from where the object before left the cursor, pulled within
  // reach of the playfield like the wait itself (a slider may end off it):
  // from the far point the cap would hold the cursor out there.
  const origin = withinPlayfield(gap.exit.p);
  const distance = len(sub(gap.centre, origin));
  let cap: DriftSpec['cap'] = null;
  if (distance >= CAP_FROM * R) {
    // The coast (at most half a radius of at least two) stays well below it.
    cap = { origin, toward: unit(sub(gap.centre, origin)), distance, share: PROGRESS_CAP };
  }
  // Less wander near an object (a stack, small spacing): it rests there.
  const rms = distance >= CAP_FROM * R ? clamp(15 + 0.015 * waitReal, 15, 50) : 2 + 0.1 * distance;
  return drift({
    from: start,
    t1: tm,
    goal,
    tau: DRIFT_TAU * rate,
    wander: wander(seed, key, rms, rate),
    ramp: 200 * rate,
    cap,
  });
}

/**
 * The bow added to a move, to either side (see `BOW_AWAY_SAME_SIDE`):
 * 0.045 of the distance (median) on flowing moves, whose turn into the hit
 * comes late, 0.035 on slower ones and 0.06 on moves of 600 ms or more.
 */
function bend(context: Context, gap: Gap, gReal: number): number {
  const { seed } = context;
  const { key } = gap;
  const median = gReal >= 600 ? 0.06 : gReal > SINGLE_MOVE ? 0.035 : 0.045;
  const size = Math.min(0.15, median * Math.exp(0.6 * gauss(seed, key, P_BOW, 0)));
  return bowSide(context, gap, gReal) * size;
}

/**
 * +1 or -1: the side it bows to, left or right of the move's way from where
 * the cursor leaves the object before (`exit`) to where it hits (`hit`),
 * which is not quite the line between the objects' centres.
 */
function bowSide(context: Context, gap: Gap, gReal: number): number {
  const { seed } = context;
  const { key, before, after } = gap;
  const d = sub(gap.hit.p, gap.exit.p);
  const sideOf = (q: Vec | null, from: Vec): number => (q ? Math.sign(cross(d, sub(q, from))) : 0);
  const next = sideOf(after, gap.hit.p);
  const prev = sideOf(before, gap.exit.p);
  const draw = naturalRandom(seed, key, P_BOW, 4);
  if (next !== 0 && next === prev) {
    const way = sub(gap.exit.p, before!);
    const curve =
      gReal < CURVE_TIME &&
      len(way) > 1 &&
      Math.abs(angleBetween(unit(way), unit(d))) < (CURVE_TURN * Math.PI) / 180;
    const away =
      draw < table(curve ? BOW_AWAY_CURVE : BOW_AWAY_SAME_SIDE, len(d) / context.run.radius);
    return away ? -next : next;
  }
  if (next !== 0) return draw < BOW_TOWARD_NEXT ? next : -next;
  return naturalRandom(seed, key, P_BOW, 3) < 0.5 ? 1 : -1;
}

/** Resting after the last object: coasting to rest, then wandering for `duration` ms. */
export function planRest(context: Context, exit: State, duration: number, key: number): Piece[] {
  const { run, seed, rate } = context;
  const coast = 40 * rate;
  const coastEnd: State = {
    t: exit.t + coast,
    p: add(exit.p, capLength(mul(exit.v, 0.5 * coast), 0.5 * run.radius)),
    v: [0, 0],
  };
  return [
    hermiteMove(exit, coastEnd, { warp: 0, bend: 0, tangentCap: run.radius }),
    drift({
      from: coastEnd,
      t1: exit.t + Math.max(duration, coast + 1),
      goal: () => coastEnd.p,
      tau: DRIFT_TAU * rate,
      // Its own stream: the wait before the same object draws P_WANDER.
      wander: wander(seed, key, 25, rate, P_REST),
      ramp: 200 * rate,
      cap: null,
    }),
  ];
}
