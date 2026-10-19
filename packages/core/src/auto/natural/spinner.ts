/**
 * How the natural cursor spins: counter-clockwise on screen, with a varying
 * radius, a wandering centre and about 380 rpm (faster when a spinner needs
 * it).
 */

import { clamp, lerp } from '../../math.ts';
import { P_SPIN, naturalRandom } from './random.ts';
import type { NaturalObject, Vec } from './types.ts';

const TAU = Math.PI * 2;

/** Same as `spinnerRotationsPerSecond` (rules/stable/spinner.ts), kept here so the style stands alone. */
function rotationsPerSecond(od: number): number {
  return od > 5 ? 2.5 + ((3.75 - 2.5) * (od - 5)) / 5 : 1.5 + ((2.5 - 1.5) * od) / 5;
}

/** Fastest spinning speed of the style in rad/ms (the game counts up to 0.05). */
export const NATURAL_SPIN_MAX = 0.047;
/** The style's usual spinning speed in rad/ms (380 rpm). */
export const NATURAL_SPIN_SPEED = (2 * Math.PI * 380) / 60000;

/**
 * Base angular speed of the natural spinner (rad/ms): 380 rpm, or faster
 * (up to `NATURAL_SPIN_MAX`) when that might not give the required rotations
 * of a spinner of `duration` ms at `od`, with a 15 % margin after the
 * 120 ms spin-up.
 */
export function naturalSpinSpeed(duration: number, od: number): number {
  let w0 = NATURAL_SPIN_SPEED;
  const need = rotationsPerSecond(od);
  const have = (w0 * 0.9 * (duration - 120)) / TAU / (duration / 1000);
  if (need > 0 && have < need * 1.15) {
    w0 = Math.min(
      NATURAL_SPIN_MAX,
      (need * 1.15 * TAU * duration) / 1000 / (0.9 * Math.max(1, duration - 120)),
    );
  }
  return w0;
}

/**
 * The cursor's position while spinning spinner `ob`, by time since its start
 * (0 to its duration). It starts at the angle the cursor comes `from`, or
 * at a random one, and speeds up over the first 120 ms. The speed is the
 * same in real time whatever the clock `rate`: a player's hand does not
 * speed up with DT, and stable counts a spinner's speed in real time but
 * its turn in beatmap time, so the speed in beatmap time is divided by the
 * rate.
 */
export function spinnerMotion(
  ob: NaturalObject,
  seed: number,
  od: number,
  from: Vec | null,
  rate = 1,
): (t: number) => Vec {
  // Human-like spinning: counter-clockwise on screen, varying radius, ~380 rpm, wandering centre.
  const dur = ob.end - ob.t;
  const r0 = naturalRandom(seed, ob.index, P_SPIN, 0);
  // Faster when 380 rpm might not give the required rotations.
  const w0 = naturalSpinSpeed(dur, od);
  const ph = [0, 1, 2, 3, 4].map((k) => naturalRandom(seed, ob.index, P_SPIN, k + 1) * TAU) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const radius = (t: number): number =>
    42 * (1 + 0.2 * Math.sin((TAU * t) / 650 + ph[0]) + 0.08 * Math.sin((TAU * t) / 230 + ph[1]));
  const cx = (t: number): number => ob.x + 5 * Math.sin((TAU * t) / 900 + ph[2]);
  const cy = (t: number): number => ob.y + 5 * Math.cos((TAU * t) / 1100 + ph[3]);
  // angle: starts where the cursor comes from, decreasing (counter-clockwise on screen, y down)
  const a0 = from ? Math.atan2(from[1] - ob.y, from[0] - ob.x) : r0 * TAU;
  const omega = (t: number): number =>
    (w0 / rate) *
    (t < 120 ? 0.35 + 0.65 * (t / 120) : 1) *
    (1 + 0.06 * Math.sin((TAU * t) / 800 + ph[4]));
  // integrate angle on a 4 ms grid
  const angles = [a0];
  for (let t = 4; t <= dur + 4; t += 4) angles.push(angles[angles.length - 1]! - omega(t - 2) * 4);
  return (t: number): Vec => {
    const k = clamp(t / 4, 0, angles.length - 1);
    const j = Math.floor(k);
    const a = lerp(angles[j]!, angles[Math.min(j + 1, angles.length - 1)]!, k - j);
    const r = radius(t);
    return [cx(t) + r * Math.cos(a), cy(t) + r * Math.sin(a)];
  };
}
