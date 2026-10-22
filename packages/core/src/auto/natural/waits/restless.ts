/**
 * The moves of a wait after its first: small twitches now and then while
 * otherwise still, or (`restless`) bursts of curving scribbles and loops.
 */

import type { Area } from '../area.ts';
import { add, len, mul, rotate, sub, unit } from '../geometry.ts';
import { type SubMove, subMoveTime } from '../submoves.ts';
import type { Context } from '../types.ts';
import type { Draws } from './draws.ts';
import type { WaitKind } from './kinds.ts';
import { settleSpot } from './settle.ts';

const TAU = Math.PI * 2;

/**
 * The time of the moves after a wait's first as a share of players'
 * median for their length (that median is of all moves; the restless ones
 * are quicker: their bursts of motion take 190 ms over 3.4 radii and peak
 * at 0.87 px/ms, median).
 */
export const WAIT_PACE = 0.7;
/** Log spread of a sub-movement's duration about players' median. */
export const TIME_SPREAD = 0.25;
/** Small moves while otherwise still (per real second), by kind, and their size (radii, median). */
export const TWITCH_RATE: Record<WaitKind, number> = {
  stay: 0.3,
  shift: 1,
  glide: 0.4,
  restless: 0,
};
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

/** Small moves now and then while otherwise still, after the first move, at `rate` a second. */
export function twitches(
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
export function restlessMoves(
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
