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
 * At rest the hand still creeps slowly (see `creep.ts`), as players' do.
 *
 * How common each is depends on the wait's length and on how far the next
 * object is (`kinds.ts`), and on the player (see `NaturalStyle.waitBias`).
 *
 * Every move is a sub-movement (see `submoves.ts`) that ends inside the
 * allowed area (see `area.ts`), clear of its edge; the path is checked
 * against the area and made simpler until it holds (`settle.ts`), so the
 * cursor neither meets the playfield's edge nor stops against the
 * anticipation's cap.
 */

import { clamp } from '../../../math.ts';
import { type Area, inArea, towardsArea } from '../area.ts';
import { add, len, mul, rotate, sub, unit } from '../geometry.ts';
import { type SubMove, subMoveTime } from '../submoves.ts';
import type { Context, Piece, State, Vec } from '../types.ts';
import { CREEP, addCreep } from './creep.ts';
import { type Draws, waitDraws } from './draws.ts';
import { type WaitKind, waitKind } from './kinds.ts';
import { liftSpans } from './lift.ts';
import { TIME_SPREAD, TWITCH_RATE, WAIT_PACE, restlessMoves, twitches } from './restless.ts';
import { STEP, checked, settleSpot } from './settle.ts';

const TAU = Math.PI * 2;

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
 * Spots to rest at are kept this many times the creep's size from the
 * area's edge, and at most this share of the radius of an area about a
 * near object.
 */
const CREEP_ROOM = 1;
const NEAR_ROOM = 0.4;
/** The room kept by the moves after the first (times that of the first). */
const MOVE_ROOM = 2.5;
/** Real ms kept still at the end, before the last move. */
const END_STILL = 20;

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
