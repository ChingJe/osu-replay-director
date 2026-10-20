/**
 * How the natural cursor spins.
 *
 * Measured on top players (real time): about 380 rpm (300 to 460 from the
 * 10th to the 90th percentile), varying about 10 % over half a second; a
 * radius of 22 to 76 px (median 41) that varies by about 20 px (quartile
 * range) during a spinner; a centre wandering by about 10 px; already
 * spinning at speed when the spinner starts. Each player always spins the
 * same way; 63 % counter-clockwise.
 */

import { clamp, lerp } from '../../math.ts';
import { P_SPIN, gauss, naturalRandom } from './random.ts';
import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from './playfield.ts';
import type { NaturalObject, Piece, State, Vec } from './types.ts';

const TAU = Math.PI * 2;

/**
 * Fastest spinning speed of the style in rad per real ms, used only when a
 * spinner needs it: the game counts up to 0.05, and this leaves room for
 * the speed's variation.
 */
export const NATURAL_SPIN_MAX = 0.055;
/** The style's median spinning speed in rad per real ms (380 rpm). */
export const NATURAL_SPIN_SPEED = (TAU * 380) / 60000;
/** The game's spinner counts at most this speed (rad per real ms). */
const COUNTED_MAX = 0.05;
/** Share of the speed at the start (it reaches full speed within 50 ms). */
const START_SHARE = 0.8;
const SPIN_UP = 50;
/** How far (px) the circle's centre wanders. */
const WANDER = 8;
/** Variation of the speed over a spinner (share, either way). */
const WAVE = 0.08;
/**
 * Real ms of a spinner lost to its first samples, at most: the first sample
 * inside only notes the angle, the next (up to two frames later, as the
 * samples lie on a grid) only sets the game's speed, and it turns from
 * there on. With the spinning's own wander around the centre this leaves
 * a margin.
 */
const LOST_AT_START = 40;

/** Per seed: counter-clockwise on screen or not, the speed (rad per real ms) and the radius (px). */
export function spinStyle(seed: number): { ccw: boolean; speed: number; radius: number } {
  return {
    ccw: naturalRandom(seed, -1, P_SPIN, 0) < 0.63,
    // gauss(k = 1) draws k 2 and 3; the radius draws k 4.
    speed: (TAU * clamp(380 + 50 * gauss(seed, -1, P_SPIN, 1), 300, 450)) / 60000,
    radius: 25 + 45 * naturalRandom(seed, -1, P_SPIN, 4),
  };
}

/**
 * The base speed (rad per real ms) of a spinner of `duration` beatmap ms
 * (`rate` beatmap ms per real ms) that needs `halfSpins` half rotations for
 * a 300: the seed's `speed`, or, when that might not give them with a 5 %
 * margin, the least steady speed that does (up to `NATURAL_SPIN_MAX`; such
 * a spinner is spun without the speed's variation and slow start, see
 * `spinPiece`), and whether it is spun steadily.
 *
 * The game turns the spinner by its own speed (rad per real ms) times the
 * beatmap time, so `w * duration` is the turn at a steady speed `w`, capped
 * at the game's count of 0.05. Taken off: the first samples (see
 * `LOST_AT_START`), the game's spinner catching up with the cursor (by
 * `0.00008 + (5000 - d) / 2000000` rad/ms per real ms), and with the seed's
 * speed its variation and slow start.
 */
export function naturalSpinSpeed(
  duration: number,
  rate: number,
  halfSpins: number,
  speed = NATURAL_SPIN_SPEED,
): { speed: number; steady: boolean } {
  const need = halfSpins * Math.PI * 1.05;
  const catchUp = 0.00008 + Math.max(0, (5000 - duration) / 2000000);
  const turn = (w: number, steady: boolean): number => {
    const counted = Math.min(COUNTED_MAX, steady ? w : w * (1 - WAVE));
    const start = steady ? 0 : SPIN_UP * (1 - START_SHARE);
    const lost = (LOST_AT_START + counted / catchUp / 2 + start) * rate;
    return counted * Math.max(0, duration - lost);
  };
  if (turn(speed, false) >= need) return { speed, steady: false };
  // The least steady speed that does, by bisection (the turn grows with w).
  let lo = 0;
  let hi = NATURAL_SPIN_MAX;
  if (turn(hi, true) < need) return { speed: hi, steady: true };
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (turn(mid, true) >= need) hi = mid;
    else lo = mid;
  }
  return { speed: Math.max(hi, speed), steady: true };
}

/**
 * The spinning of spinner `ob` (duration in beatmap ms, `rate` beatmap ms per
 * real ms), starting at the angle the cursor comes `from`. Returns the
 * piece and its state at the start (for the move into it).
 *
 * `clear` are circles (centre and radius) the cursor must not be on at the
 * start, where the spinner is pressed: the objects after it already shown
 * (the game shakes an object clicked while the one before is not done).
 * The spinning then starts at the nearest angle off them, widened at first
 * when no angle is.
 */
export function spinPiece(
  ob: NaturalObject,
  seed: number,
  from: Vec | null,
  rate: number,
  clear: readonly Circle[] = [],
): { piece: Piece; start: State } {
  const style = spinStyle(seed);
  const dur = ob.end - ob.t;
  const z = gauss(seed, ob.index, P_SPIN, 0);
  const own = style.speed * clamp(1 + 0.04 * z, 0.93, 1.07);
  // Spun faster than the seed's speed only where needed, then steadily.
  const { speed: w0, steady } = naturalSpinSpeed(dur, rate, ob.halfSpins, own);
  const wave = steady ? 0 : WAVE;
  const startShare = steady ? 1 : START_SHARE;
  // gauss k 0 and 1 draw k 0 to 3; the phases draw k 10 on.
  const r = (j: number): number => naturalRandom(seed, ob.index, P_SPIN, 10 + j) * TAU;
  const baseRadius = style.radius * clamp(1 + 0.12 * gauss(seed, ob.index, P_SPIN, 1), 0.75, 1.25);
  // Spun steadily (a spinner that needs the speed), the circle neither
  // wanders nor changes its size: seen from the spinner's centre, a small
  // circle off the centre turns unevenly, and part of the turn is lost.
  const loose = steady ? 0 : 1;
  const cx = (s: number): number => ob.x + loose * WANDER * Math.sin((TAU * s) / 900 + r(2));
  const cy = (s: number): number => ob.y + loose * WANDER * Math.cos((TAU * s) / 1100 + r(3));
  const ownRadius = (s: number): number =>
    baseRadius *
    (1 +
      loose * (0.25 * Math.sin((TAU * s) / 650 + r(0)) + 0.1 * Math.sin((TAU * s) / 230 + r(1))));
  // A widened start narrows back smoothly (no kink when it is done).
  const narrowing = (s: number): number => {
    const u = clamp(s / WIDEN_MS, 0, 1);
    return 1 - u * u * (3 - 2 * u);
  };
  let a0 = from ? Math.atan2(from[1] - ob.y, from[0] - ob.x) : r(4);
  let widen = 0;
  if (clear.length > 0) {
    // Widened no further than keeps the whole circle on the playfield while
    // it narrows back.
    let room = WIDEN_MOST;
    for (let s = 0; s < WIDEN_MS; s += 2) {
      const [x, y] = [cx(s), cy(s)];
      const edge = Math.min(x, PLAYFIELD_WIDTH - x, y, PLAYFIELD_HEIGHT - y);
      room = Math.min(room, (edge - ownRadius(s)) / narrowing(s));
    }
    const start = clearStart([cx(0), cy(0)], ownRadius(0), a0, clear, room);
    a0 = start.angle;
    widen = start.widen;
  }
  const radius = (s: number): number => ownRadius(s) + widen * narrowing(s);
  const sign = style.ccw ? -1 : 1;
  /** Angular speed (rad per real ms) at `s` real ms into the spinner. */
  const omega = (s: number): number =>
    w0 *
    lerp(startShare, 1, clamp(s / SPIN_UP, 0, 1)) *
    (1 + wave * Math.sin((TAU * s) / 700 + r(5)));
  // The angle, integrated on a 2 ms (real) grid.
  const step = 2;
  const angles = [a0];
  const totalReal = dur / rate;
  for (let s = step; s <= totalReal + step; s += step) {
    angles.push(angles[angles.length - 1]! + sign * omega(s - step / 2) * step);
  }
  const at = (time: number): Vec => {
    const s = clamp((time - ob.t) / rate, 0, totalReal);
    const k = s / step;
    const j = Math.min(Math.floor(k), angles.length - 2);
    const a = lerp(angles[j]!, angles[j + 1]!, k - j);
    const rr = radius(s);
    return [cx(s) + rr * Math.cos(a), cy(s) + rr * Math.sin(a)];
  };
  const piece: Piece = { t0: ob.t, t1: ob.end, at };
  const p0 = at(ob.t);
  const p1 = at(ob.t + rate);
  return { piece, start: { t: ob.t, p: p0, v: [(p1[0] - p0[0]) / rate, (p1[1] - p0[1]) / rate] } };
}

/** Room (px) kept from a circle the spinning must start off (the tremor's reach and more). */
const CLEAR_MARGIN = 6;
/** Real ms over which a start widened to keep off a circle narrows back. */
const WIDEN_MS = 150;

/**
 * The circles (of radius `R`) of the objects after spinner `k` that are
 * shown when it starts, which its spinning starts off (see `spinPiece`).
 * The objects come in time order, so those shown by then come first.
 */
export function shownAfter(objects: readonly NaturalObject[], k: number, R: number): Circle[] {
  const start = objects[k]!.t;
  const shown: Circle[] = [];
  for (let j = k + 1; j < objects.length && objects[j]!.appear <= start; j++) {
    const later = objects[j]!;
    if (later.kind !== 'spinner') shown.push({ p: [later.x, later.y], r: R });
  }
  return shown;
}

/** A circle on the playfield: centre and radius (px). */
interface Circle {
  readonly p: Vec;
  readonly r: number;
}

/** Steps (radians) between the start angles tried, and (px) between the widenings. */
const ANGLE_STEP = Math.PI / 36;
const WIDEN_STEP = 4;
/** The most (px) a start is widened to keep off circles. */
const WIDEN_MOST = 160;

/**
 * The start angle nearest `angle` on the circle of `radius` around `centre`
 * whose point is off every circle of `clear` (by `CLEAR_MARGIN`), and how
 * much wider (px), at most `room`, the circle has to start when none is
 * (unchanged when even the widest start is not off them).
 */
function clearStart(
  centre: Vec,
  radius: number,
  angle: number,
  clear: readonly Circle[],
  room: number,
): { angle: number; widen: number } {
  const off = (a: number, r: number): boolean => {
    const x = centre[0] + r * Math.cos(a);
    const y = centre[1] + r * Math.sin(a);
    return clear.every((c) => Math.hypot(x - c.p[0], y - c.p[1]) >= c.r + CLEAR_MARGIN);
  };
  for (let widen = 0; widen <= Math.max(0, Math.min(WIDEN_MOST, room)); widen += WIDEN_STEP) {
    for (let k = 0; k * ANGLE_STEP <= Math.PI; k++) {
      for (const a of k === 0 ? [angle] : [angle + k * ANGLE_STEP, angle - k * ANGLE_STEP]) {
        if (off(a, radius + widen)) return { angle: a, widen };
      }
    }
  }
  return { angle, widen: 0 };
}
