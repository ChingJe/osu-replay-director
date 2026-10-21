/**
 * The natural cursor's velocity where it presses a circle or slider head.
 *
 * Measured on top players: the speed at the hit as a share of the mean
 * speed the moves in and out need is 0.92 to 0.96 in streams (under 100 ms
 * between hits), 0.34 at 100 to 125 ms, 0.24 at 150 to 200 ms and 0.13 from
 * 250 ms on, and the cursor comes to a stop on notes 400 ms or more apart.
 * Straight on it carries much more (0.76 at 0 to 30 degrees for 100 to
 * 250 ms) than turning back (0.21 beyond 150 degrees); the spread is wide
 * (quartiles about half and one and a half times the median). In streams
 * the direction has turned about half way from the way in to the way out
 * at the hit; jumps come in nearly straight and turn at the hit (see
 * `JUMP_TURNED`). (The shares are set a little higher for streams here: the
 * moves between close hits run straighter than the velocities at their
 * ends, see `gaps.ts`.)
 */

import { clamp, lerp } from '../../math.ts';
import { table } from './interpolate.ts';
import { len, mul, rotate, unit, angleBetween } from './geometry.ts';
import { P_FLOW, gauss } from './random.ts';
import type { Context, NaturalRun, Vec } from './types.ts';

/**
 * How much a hit `gapReal` ms (real, the mean to its neighbours) and
 * `spacing` radii from its neighbours belongs to a stream (1) rather than
 * to jumps (0): close in time and in space. In streams
 * players' cursors flow through the notes on one smooth curve: the speed
 * at a click is that halfway between clicks (1.01 times, median; the
 * spread from note to note 0.35 in log), turning is spread over the way
 * between notes (two thirds of it near the clicks, against nine tenths for
 * a polygon), and the path cuts the corners (0.98 of the length through
 * the centres).
 */
export function streamShare(gapReal: number, spacing: number): number {
  const time = clamp((STREAM_UNTIL - gapReal) / (STREAM_UNTIL - STREAM_FROM), 0, 1);
  const space = clamp(
    (STREAM_SPACING_UNTIL - spacing) / (STREAM_SPACING_UNTIL - STREAM_SPACING),
    0,
    1,
  );
  return time * space;
}
const STREAM_FROM = 100;
const STREAM_UNTIL = 130;
/**
 * Spacing (radii) up to which hits close in time make a stream, and from
 * which they are jumps (fast big jumps run nearly straight and turn at the
 * hits: their arcs over the middle of the way are 0.06 of the distance,
 * standard deviation, and do not follow the move before).
 */
const STREAM_SPACING = 2;
const STREAM_SPACING_UNTIL = 3.5;

/** Speed share by the mean gap (real ms) to the neighbours. */
const SHARE: readonly [number, number][] = [
  [80, 1],
  [95, 1],
  [115, 0.3],
  [175, 0.24],
  [300, 0.13],
  [400, 0.08],
  [500, 0.02],
];
/** Factor by the turn (degrees), for gaps of 100 ms and more. */
const TURN_FACTOR: readonly [number, number][] = [
  [15, 2.1],
  [45, 1.7],
  [75, 1.27],
  [105, 1.1],
  [135, 0.86],
  [165, 0.73],
];
/** Factor by the turn (degrees) in streams. */
const STREAM_TURN_FACTOR: readonly [number, number][] = [
  [60, 1],
  [180, 0.55],
];
/**
 * How far the direction has turned as it arrives (share of the turn): in
 * streams half way (the curve through the notes turns evenly); in jumps,
 * however fast, hardly (players' last 15 % of a jump runs 8 degrees off
 * the straight way towards the way on, median, quartiles -6 and 27: they
 * come in nearly straight and turn at the hit).
 */
const STREAM_TURNED = 0.5;
const JUMP_TURNED = 0.12;

/**
 * Spread (log, standard deviation) of the speed at a hit from hit to hit,
 * and of how far its direction has turned (share of the turn): players'
 * moves leave some hits nearly stopped and others at speed (the speed of
 * the first frame after a hit as a share of the move's mean: 0.06 to 0.94
 * for the 10th to 90th percentile), and set off up to 85 degrees off the
 * straight way (90th percentile).
 */
const SPEED_SPREAD = 0.95;
const TURNED_SPREAD = 0.25;
/** The same in streams (players' speed at clicks over that halfway between them: 0.35 in log from note to note). */
const STREAM_SPEED_SPREAD = 0.25;
const STREAM_TURNED_SPREAD = 0.08;
/**
 * Spread (radians, standard deviation) from hit to hit of how far the way
 * out turns back to the side the way in carries on to (players: the first
 * 15 % of a jump of 80 to 400 ms runs 4 to 10 degrees that way, median,
 * with quartiles about 15 degrees either side).
 */
const CARRY_SPREAD = (15 * Math.PI) / 180;
/**
 * The most (radians) it turns that way, and the other way: players' first
 * 15 % of a jump runs up to 34 degrees off the straight way (75th
 * percentile, either side; 87 at the 90th), a hook at the hit that
 * straightens at once, rarely back against the way in (30 degrees or more
 * that way: 4 %, left out here, where it reads as a jerk back).
 */
const CARRY_MOST = (50 * Math.PI) / 180;
const CARRY_BACK = (20 * Math.PI) / 180;
/**
 * The speed arriving at a jump's hit as a share of that leaving it
 * (players' last frame before a hit runs at 0.43 of the move's mean speed,
 * median, the first after it at 0.37; here the speeds at a hit are drawn
 * as one): in streams the same. `NaturalTuning.arriveSpeed` scales it, up
 * to the speed it leaves with.
 */
const ARRIVE_SHARE = 0.6;
/**
 * The speeds at a jump's hits as a share of the table's (`SHARE`, measured
 * on all moves): jumps leave at 0.37 of their mean speed, median.
 */
const JUMP_SPEED = 0.85;

/**
 * Turning back (a back-and-forth jump, A to B and back to A): players slow
 * nearly to a stop at the hit and turn there, a sharp cusp, coming back
 * along nearly the same line. Measured on jumps of 80 to 400 ms and 2 radii
 * or more, the slowest the cursor gets about the hit (60 Hz steps, share of
 * the mean speed of the moves in and out; median, quartiles) is 0.33 (0.10
 * to 0.67) for turns of 45 to 90 degrees, 0.18 (0.08 to 0.32) for 90 to
 * 135, 0.13 (0.07 to 0.22) for 135 to 160 and 0.11 (0.05 to 0.18) beyond;
 * and the heading turns more than 30 degrees while still moving at 0.3 of
 * that speed or more (a loop or a fast corner rather than a cusp) at 30 %,
 * 14 % and 9 % of the hits in the last three. Their last 15 % in runs
 * within a few degrees of the straight way in when turning back (median 3
 * degrees towards the way on, quartiles -14 and 22, for 160 degrees or
 * more), while into turns of 90 to 135 degrees they often start turning
 * early (16 degrees towards the way on, median; 75th percentile 50). So
 * from `REVERSE_FROM` degrees to `REVERSE_TO` (in jumps only) the speed at
 * the hit drops to `REVERSE_SPEED` times (and its spread from hit to hit to
 * `REVERSE_SPREAD` times; the arrival a further `REVERSE_ARRIVE` times),
 * and from `REVERSE_TURNED_FROM` degrees the direction it arrives in turns
 * `REVERSE_TURNED` times as far towards the way out. (Turned that way at
 * speed, the cursor rounds the turn into an open loop and comes back off
 * the line it went out on. Starting either earlier straightens jumps that
 * turn less: their arcs come from the velocities at their ends.)
 */
const REVERSE_FROM = 110;
const REVERSE_TURNED_FROM = 145;
const REVERSE_TO = 170;
const REVERSE_SPEED = 0.45;
const REVERSE_SPREAD = 0.6;
const REVERSE_ARRIVE = 0.7;
const REVERSE_TURNED = 0.3;

/** How much a turn of `degrees` turns back (0 to 1, from `from` degrees to `REVERSE_TO`). */
export function turningBack(degrees: number, from = REVERSE_FROM): number {
  return clamp((degrees - from) / (REVERSE_TO - from), 0, 1);
}

const lerp2 = (a: Vec, b: Vec, u: number): Vec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];

/** A move into or out of a hit: its displacement (px) and duration (beatmap ms). */
export interface Leg {
  readonly d: Vec;
  readonly dt: number;
}

/** What `hitVelocity` needs of the path's context. */
export type VelocityContext = Pick<Context, 'seed' | 'rate' | 'style' | 'tuning'> & {
  readonly run: Pick<NaturalRun, 'radius'>;
};

/**
 * Velocity (px per beatmap ms) at a hit between the move in and the move
 * out (either may be missing), as it arrives and as it leaves. `key` keys
 * the randomness (the object's beatmap index).
 *
 * It arrives with its direction turned part of the way towards the move
 * out (players' turn into a hit late). Out of a jump it leaves nearly
 * straight for the next object, turned a few degrees back to the side the
 * way in carries on to, as players do (a turn the other way reads as a
 * hook). In a stream it leaves as it arrives (the curve through the notes
 * turns evenly). Turning back, it nearly stops at the hit, a sharp cusp
 * (see `REVERSE_FROM`). The tuning scales a jump's speeds and how widely
 * it leaves (`arriveSpeed`, `departSpeed`, `departureSpread`).
 */
export function hitVelocity(
  context: VelocityContext,
  legIn: Leg | null,
  legOut: Leg | null,
  key: number,
): { arrive: Vec; leave: Vec } {
  const { seed, rate, style, tuning } = context;
  const radius = context.run.radius;
  const speed = (leg: Leg | null): number => (leg && leg.dt > 0 ? len(leg.d) / leg.dt : 0);
  const legs = [legIn, legOut].filter((leg): leg is Leg => leg !== null && leg.dt > 0);
  if (legs.length === 0) return { arrive: [0, 0], leave: [0, 0] };
  const gap = legs.reduce((sum, leg) => sum + leg.dt, 0) / legs.length / rate;
  const uIn = legIn ? unit(legIn.d) : ([0, 0] as Vec);
  const uOut = legOut ? unit(legOut.d) : ([0, 0] as Vec);
  let share = table(SHARE, gap);
  const spacing = legs.reduce((sum, leg) => sum + len(leg.d), 0) / legs.length / radius;
  const stream = streamShare(gap, spacing);
  let direction: Vec;
  let leaving: Vec;
  /** How much the hit turns back (see `REVERSE_FROM`). */
  let reverse = 0;
  /** The same for the direction it arrives in (see `REVERSE_TURNED_FROM`). */
  let reverseTurned = 0;
  if (len(uIn) > 0 && len(uOut) > 0) {
    const turn = angleBetween(uIn, uOut);
    const degrees = (Math.abs(turn) * 180) / Math.PI;
    reverse = (1 - stream) * turningBack(degrees);
    reverseTurned = (1 - stream) * turningBack(degrees, REVERSE_TURNED_FROM);
    const streamFactor = table(STREAM_TURN_FACTOR, degrees);
    const jumpFactor = table(TURN_FACTOR, degrees);
    share *= lerp(streamFactor, jumpFactor, clamp((gap - 90) / 20, 0, 1));
    // How far it has turned varies from hit to hit and from player to player
    // (in streams little: the curve through the notes turns evenly).
    const turned =
      clamp(
        lerp(JUMP_TURNED, STREAM_TURNED, stream) +
          (1 - stream) * style.turnedBias +
          lerp(TURNED_SPREAD, STREAM_TURNED_SPREAD, stream) * gauss(seed, key, P_FLOW, 1),
        -0.1,
        1.2,
      ) * lerp(1, REVERSE_TURNED, reverseTurned);
    direction = rotate(uIn, turn * turned);
    // Out of a jump: towards the next object, turned a little back to the
    // side the way in carries on to (the player's own amount, varying from
    // hit to hit), never past the way in.
    const wide = tuning.departureSpread;
    const carry = clamp(
      style.carry + CARRY_SPREAD * wide * gauss(seed, key, P_FLOW, 2),
      -Math.min(CARRY_BACK, 0.3 * Math.abs(turn)),
      Math.min(CARRY_MOST * wide, 0.5 * Math.abs(turn)),
    );
    const jumpOut = rotate(uOut, -Math.sign(turn) * carry);
    leaving = stream > 0 ? unit(lerp2(jumpOut, rotate(uIn, turn * turned), stream)) : jumpOut;
  } else {
    direction = len(uIn) > 0 ? uIn : uOut;
    leaving = direction;
    share *= 0.5;
  }
  const mean = legs.reduce((sum, leg) => sum + speed(leg), 0) / legs.length;
  // In streams the speed stays even (and the player's own habit at hits matters little).
  const spread = clamp(
    style.flow ** (1 - stream) *
      Math.exp(
        lerp(SPEED_SPREAD, STREAM_SPEED_SPREAD, stream) *
          lerp(1, REVERSE_SPREAD, reverse) *
          gauss(seed, key, P_FLOW),
      ),
    0.02,
    3,
  );
  const magnitude =
    lerp(JUMP_SPEED * tuning.departSpeed, 1, stream) *
    lerp(1, REVERSE_SPEED, reverse) *
    Math.min(share * spread * mean, 1.1 * Math.max(speed(legIn), speed(legOut)));
  // Of the speed it leaves with (which `departSpeed` already scales).
  const arriveShare = Math.min(1, (ARRIVE_SHARE * tuning.arriveSpeed) / tuning.departSpeed);
  return {
    arrive: mul(
      direction,
      magnitude * lerp(arriveShare, 1, stream) * lerp(1, REVERSE_ARRIVE, reverse),
    ),
    leave: mul(leaving, magnitude),
  };
}
