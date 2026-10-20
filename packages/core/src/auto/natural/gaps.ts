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
 * - While waiting, the cursor is now quiet, now active (see `idle`), and
 *   gets part of the way towards the next object, also before it appears:
 *   43 % of the way when it appears (median; 22 % and 62 % at the
 *   quartiles). In a long wait it sets off soon after it is let go and then
 *   stays about there, even through waits of several seconds. That
 *   anticipation comes from the rhythm and from knowing the map, not from
 *   seeing the object: its direction is off by about 20 degrees (median),
 *   and the direction changes visibly once the object is there.
 *
 * Before an object appears, the cursor here sets off towards a guess of
 * where it is (its direction and distance off at random), and never gets
 * more than `PROGRESS_CAP` of the way from where the object before left it
 * (players: 0.69 at the 90th percentile); it corrects towards the object
 * `REACTION` ms after it appears. An object already near the cursor
 * (within `CAP_FROM` radii) is not moved away from: the cursor rests there
 * and only twitches.
 */

import { clamp, lerp } from '../../math.ts';
import { streamShare } from './flow.ts';
import { anticipation, flickTime, idle } from './idle.ts';
import { table } from './interpolate.ts';
import { add, capLength, len, mul, rotate, sub, unit } from './geometry.ts';
import { hermiteMove, stateOf } from './pieces.ts';
import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH, inPlayfield, onPlayfield } from './playfield.ts';
import { P_BOW, P_DWELL, P_GUESS, gauss, gauss2, naturalRandom } from './random.ts';
import type { Context, Piece, State, Vec } from './types.ts';

/** Longest gap (real ms) moved in one flowing move. */
const SINGLE_MOVE = 220;
/** Real ms after an object appears before the cursor corrects towards it. */
const REACTION = 120;
/**
 * Most of the way (share) the cursor gets towards an object before it may
 * correct (players often get further: 0.76 and 0.92 of the way at the 75th
 * and 90th percentiles of the most they get in a wait).
 */
export const PROGRESS_CAP = 0.6;
/**
 * The coast after a hit: the share of its speed the cursor keeps at its
 * end, at most `COAST_FASTEST` px per real ms.
 */
const COAST_KEEP = 0.4;
const COAST_FASTEST = 0.6;
/**
 * How long it coasts (real ms): median and log spread, at least
 * `COAST_SHORTEST`, at most `COAST_LONGEST` (`COAST_LONGEST_OFF` off the
 * playfield, where it soon turns back) and `COAST_SHARE` of the gap.
 */
const COAST_MS = 60;
const COAST_SPREAD = 0.9;
const COAST_SHORTEST = 10;
const COAST_LONGEST = 300;
const COAST_LONGEST_OFF = 40;
const COAST_SHARE = 0.3;
/** The most of the way to the next object (share) the coast covers. */
const COAST_WAY = 0.2;
/** Below this speed (px per real ms) at the hit the coast shortens (to the shortest when stopped). */
const COAST_FROM_SPEED = 0.5;
/**
 * Ways shorter than `SLOW_WAY_UNTIL` radii (blended in over the radius
 * below) are moved slowly, over up to `SLOW_MOVE_LONGEST` real ms.
 */
const SLOW_WAY_UNTIL = 4;
const SLOW_MOVE_LONGEST = 700;
/** How far (share of the way) inside the cap the anticipation rests at most. */
const HOME_MARGIN = 0.08;
/** The cap holds for objects at least this many radii from where the cursor was left. */
const CAP_FROM = 2;
/** Standard deviation (radians) of the guessed direction. */
const GUESS_ANGLE = (24 * Math.PI) / 180;
/** Standard deviation of the guessed distance (log). */
const GUESS_DISTANCE = 0.25;
/**
 * Flowing moves: the share kept of the end tangents' parts across the move,
 * and how late the turn into the hit comes (players' direction hardly turns
 * in the last 30 % of a move: about 10 degrees). The end tangent's part
 * across the move is weighted by `u^24` (`MoveShape.turnNearEnd`): 0.1 % at
 * three quarters of the time, 8 % at 90 %, 29 % at 95 %, so the turn falls
 * in the last few percent; with it the last 30 % turn 6 to 20 degrees on
 * fast jumps (players 7 to 12).
 */
const ACROSS_KEPT = 0.4;
const TURN_NEAR_END = 24;
/**
 * Spread (standard deviation) of a flowing move's time warp from move to
 * move: players' fastest point lies at 0.25 to 0.75 of the move (10th to
 * 90th percentile), at 0.42 to 0.59 on average per player.
 */
const WARP_SPREAD = 0.2;
/**
 * The size of a move's own bow (share of the distance, median): moves under
 * `BOW_LONG_FROM` real ms, and longer ones (see `bend`).
 */
const BOW = 0.035;
const BOW_LONG = 0.045;
const BOW_LONG_FROM = 600;
/**
 * When the bow peaks (share of the time, median and standard deviation):
 * players' paths stray more late in a move than early (0.033 of the
 * distance three quarters of the way, against 0.016 a quarter of the way,
 * median absolute), as the aim is corrected on the way in.
 */
const BOW_AT = 0.46;
const BOW_AT_SPREAD = 0.1;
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
        (0.28 / (1 + (speedLength / (D0 + 1)) ** 2) +
          context.style.warpShift +
          WARP_SPREAD * gauss(seed, key, P_BOW, 5)),
      -0.6,
      0.6,
    );
    return [
      hermiteMove(exit, hit, {
        warp,
        bend: jump * bend(context, gap, gReal),
        bendAt: bendAt(context, gap),
        tangentCap: D0 + 0.5 * R,
        // Players run nearly straight between close hits and turn at them.
        across: lerp(1, ACROSS_KEPT, jump),
        turnNearEnd: jump * TURN_NEAR_END,
        // Big jumps leave nearly straight for the target (the way in is not
        // carried on): players' paths bulge evenly, peaking mid-move.
        turnNearStart: jump * table(STRAIGHT_START, D0 / R),
      }),
    ];
  }
  const pieces: Piece[] = [];
  // Carrying on after the hit, slowing down (players keep moving for a
  // while after a hit: 33 ms before they first nearly rest, median, 370 ms
  // at the 75th percentile; here 60 ms, median, at most 300 ms and a
  // radius, shorter when it was barely moving), then waiting. That
  // momentum may carry the cursor a little past the cap or away from a
  // near object, as it does players'; the waiting that follows only never
  // takes it further (see `waitTowards`). Off the playfield (a slider
  // ending off it) it soon turns back.
  const outside = !onPlayfield(exit.p);
  // Barely moving at the hit, there is nothing to coast on: the waiting
  // (which starts moving at once) takes over.
  const moving = clamp((len(exit.v) * rate) / COAST_FROM_SPEED, 0, 1);
  // A short way with time to spare is taken slowly over most of the gap
  // (players are half way at 0.39 of it, median, on ways of 0.5 to 3 radii
  // and gaps of 250 ms or more), not in a quick hop and a wait: hardly any
  // coast first.
  /** How short the way is: 1 up to `SLOW_WAY_UNTIL` - 1 radii, 0 from `SLOW_WAY_UNTIL`. */
  const shortWay = clamp((SLOW_WAY_UNTIL * R - D0) / R, 0, 1);
  const coastReal = clamp(
    (1 - shortWay) * COAST_MS * moving * Math.exp(COAST_SPREAD * gauss(seed, key, P_DWELL, 2)),
    COAST_SHORTEST,
    Math.min(outside ? COAST_LONGEST_OFF : COAST_LONGEST, COAST_SHARE * gReal),
  );
  const coast = coastReal * rate;
  // It carries on at a share of its speed (the waiting takes over from there).
  const carry = outside
    ? ([0, 0] as Vec)
    : capLength(mul(exit.v, lerp(COAST_KEEP, 1, shortWay)), COAST_FASTEST / rate);
  const coastEnd: State = {
    t: exit.t + coast,
    p: add(exit.p, capLength(mul(add(exit.v, carry), 0.5 * coast), Math.min(R, COAST_WAY * D0))),
    v: carry,
  };
  pieces.push(hermiteMove(exit, coastEnd, { warp: 0, bend: 0, tangentCap: R }));
  const ts = coastEnd.t;
  const dwellWanted = Math.min(0.2 * gReal, 90) * rate;
  const moveWanted = Math.min(0.75 * gReal, lerp(240, SLOW_MOVE_LONGEST, shortWay)) * rate;
  const known = gap.appear + REACTION * rate;
  let tm = Math.max(ts, hit.t - dwellWanted - moveWanted);
  if (known > ts) tm = Math.max(tm, Math.min(known, hit.t - 130 * rate), gap.appear);
  // From off the playfield (a slider ending off it), a wait too short to
  // come back unhurried is left out: the last move takes the cursor on
  // from there in all the time there is, rather than in what is left after
  // a hurried return.
  const off = len(sub(inPlayfield(coastEnd.p), coastEnd.p));
  if (off > 0.5 && tm - ts < flickTime(off) * rate) tm = ts;
  const available = hit.t - tm;
  const dwell = clamp(available - moveWanted, Math.min(30 * rate, available / 4), dwellWanted);
  let from: State = coastEnd;
  if (tm - ts > 1) {
    const waiting = waitTowards(context, gap, coastEnd, tm, known);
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
  pieces.push(
    hermiteMove(from, arrival, {
      warp: 0.3,
      bend: bend(context, gap, gReal),
      bendAt: bendAt(context, gap),
      tangentCap: distance + 0.5 * R,
    }),
  );
  pieces.push(hermiteMove(arrival, hit, { warp: 0, bend: 0, tangentCap: 0.5 * R }));
  return pieces;
}

/**
 * Waiting from `start` (the end of the coast after the hit) until `tm`:
 * quiet and active by turns (see `idle`), part of the way towards the
 * object (a guess of it until it is known at `known`), never past
 * `PROGRESS_CAP` of the way from where the object before left the cursor,
 * and near an object that is near (within `CAP_FROM` radii).
 *
 * Whether the object is near is judged from where the object before left
 * the cursor (a circle's press, a slider's end), not from where the coast
 * took it, so the coast does not change it. It is near when it is near
 * that point or that point pulled into the playfield (from where the cap
 * of a far object counts): a slider may end off the playfield beside an
 * object either on it or off it. Near, the cursor is kept within the distance the coast
 * left it at: it may have carried the cursor away a little, and from there
 * on it is never further.
 */
function waitTowards(context: Context, gap: Gap, start: State, tm: number, known: number): Piece {
  const { run, seed } = context;
  const R = run.radius;
  const { key } = gap;
  // From within the playfield when it was left off it (a slider ending off it).
  const origin = inPlayfield(gap.exit.p);
  const distance = len(sub(gap.centre, origin));
  const close = Math.min(len(sub(gap.centre, gap.exit.p)), distance) < CAP_FROM * R;
  let limit = inPlayfield;
  let home: Vec | null = null;
  if (close) {
    // Not away from it: within the distance it was left at (or half a
    // radius), and within the playfield or, for an object off it, as far
    // off as the object is.
    const area = (q: Vec): Vec => [
      clamp(q[0], Math.min(0, gap.centre[0]), Math.max(PLAYFIELD_WIDTH, gap.centre[0])),
      clamp(q[1], Math.min(0, gap.centre[1]), Math.max(PLAYFIELD_HEIGHT, gap.centre[1])),
    ];
    const reach = Math.max(len(sub(gap.centre, area(start.p))), 0.5 * R);
    limit = (q) => towards(gap.centre, area(q), reach);
  } else {
    const way = unit(sub(gap.centre, origin));
    /** `q` within the playfield and at most `share` of the way along (towards the origin). */
    const within = (q: Vec, share: number): Vec => {
      const r = inPlayfield(q);
      const along = (r[0] - origin[0]) * way[0] + (r[1] - origin[1]) * way[1];
      const most = share * distance;
      // Back towards the origin (within the playfield too, as both ends are).
      return along > most ? add(origin, mul(sub(r, origin), most / along)) : r;
    };
    limit = (q) => within(q, PROGRESS_CAP);
    const share = anticipation(naturalRandom(seed, key, P_GUESS, 3), PROGRESS_CAP);
    let off = 0;
    let far = 1;
    if (known > start.t) {
      // Not seen yet: a guess, off in direction and distance.
      off = GUESS_ANGLE * gauss(seed, key, P_GUESS, 0);
      far = Math.exp(GUESS_DISTANCE * gauss(seed, key, P_GUESS, 1));
    }
    // `share` is players' progress (by the distance left): the point that
    // much nearer the object, seen from the object `off` to one side.
    // It rests clear of the cap: resting on the cap's line, every move
    // away from the origin would stop against it at once.
    home = within(
      add(gap.hit.p, mul(rotate(sub(origin, gap.hit.p), off), 1 - share * far)),
      PROGRESS_CAP - HOME_MARGIN,
    );
  }
  return idle(context, {
    from: start,
    t1: tm,
    key,
    stream: 0,
    home,
    limit,
    calm: close,
    appear: gap.appear,
  });
}

/** `p`, or the point towards `centre` from it at most `reach` from `centre`. */
function towards(centre: Vec, p: Vec, reach: number): Vec {
  const d = len(sub(p, centre));
  return d > reach ? add(centre, mul(sub(p, centre), reach / d)) : p;
}

/**
 * The bow added to a move, to either side (see `bowSide`), plus
 * the player's own by the direction (see `NaturalStyle`). Players' jumps of
 * 4 radii or more run close to straight: the best arc over the middle of
 * the way is 0.031 to 0.034 of the distance (median, absolute; standard
 * deviation 0.05 within a replay), the rest of the deviation an irregular
 * wobble (see `motionJitter`) and the hooks at the ends.
 */
function bend(context: Context, gap: Gap, gReal: number): number {
  const { seed } = context;
  const { key } = gap;
  const median = gReal >= BOW_LONG_FROM ? BOW_LONG : BOW;
  const size = Math.min(0.15, median * Math.exp(0.6 * gauss(seed, key, P_BOW, 0)));
  // The player's own bow by direction on screen, and to one side.
  const { style } = context;
  const d = sub(gap.hit.p, gap.exit.p);
  const own = style.pivotAmp * Math.cos(Math.atan2(d[1], d[0]) - style.pivotPhase) + style.bowBias;
  return bowSide(context, gap) * size + own;
}

/** When a move's bow peaks (see `BOW_AT`). */
function bendAt(context: Context, gap: Gap): number {
  return BOW_AT + BOW_AT_SPREAD * gauss(context.seed, gap.key, P_BOW, 7);
}

/**
 * +1 or -1: the side it bows to, at random. (Players' arcs over the middle
 * of a jump go to either side about evenly, whichever side the objects
 * before and after lie on: 52 % away from the object after when both lie
 * on the same side, 54 % when they lie on opposite sides.)
 */
function bowSide(context: Context, gap: Gap): number {
  return naturalRandom(context.seed, gap.key, P_BOW, 3) < 0.5 ? 1 : -1;
}

/** Resting after the last object: coasting to rest, then waiting (see `idle`) for `duration` ms. */
export function planRest(context: Context, exit: State, duration: number, key: number): Piece[] {
  const { run, rate } = context;
  const coast = 40 * rate;
  const coastEnd: State = {
    t: exit.t + coast,
    p: add(exit.p, capLength(mul(exit.v, 0.5 * coast), 0.5 * run.radius)),
    v: [0, 0],
  };
  return [
    hermiteMove(exit, coastEnd, { warp: 0, bend: 0, tangentCap: run.radius }),
    idle(context, {
      from: coastEnd,
      t1: exit.t + Math.max(duration, coast + 1),
      key,
      // Its own draws: the wait before the same object uses stream 0.
      stream: 1,
      home: null,
      limit: inPlayfield,
      calm: false,
      // Nothing comes next.
      appear: Number.POSITIVE_INFINITY,
    }),
  ];
}
