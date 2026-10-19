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
/** Variation of the speed over a spinner (share, either way). */
const WAVE = 0.08;
/**
 * Real ms between the cursor's samples in a spinner (see Auto's thinning).
 * The first sample inside only notes the angle and the game's speed follows
 * a sample later, so about two of them are lost.
 */
const FRAME = 20;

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
 * at the game's count of 0.05. Taken off: two samples (the first only notes
 * the angle, and the speed follows a sample late), the game's spinner
 * catching up with the cursor
 * (by `0.00008 + (5000 - d) / 2000000` rad/ms per real ms), and with the
 * seed's speed its variation and slow start.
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
    const lost = (2 * FRAME + counted / catchUp / 2 + start) * rate;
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
 */
export function spinPiece(
  ob: NaturalObject,
  seed: number,
  from: Vec | null,
  rate: number,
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
  const radius = (s: number): number =>
    baseRadius *
    (1 + 0.25 * Math.sin((TAU * s) / 650 + r(0)) + 0.1 * Math.sin((TAU * s) / 230 + r(1)));
  const cx = (s: number): number => ob.x + 8 * Math.sin((TAU * s) / 900 + r(2));
  const cy = (s: number): number => ob.y + 8 * Math.cos((TAU * s) / 1100 + r(3));
  const sign = style.ccw ? -1 : 1;
  const a0 = from ? Math.atan2(from[1] - ob.y, from[0] - ob.x) : r(4);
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
