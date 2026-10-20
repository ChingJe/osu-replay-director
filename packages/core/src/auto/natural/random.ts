/**
 * The natural cursor's randomness: deterministic numbers keyed by (seed,
 * index, purpose, k), so that a part of a map computed alone matches the
 * whole map. The index is the object's index in the whole beatmap; -1 for
 * draws made once per seed (the style of the play); for streams that follow
 * the time rather than the objects (the wobble), the number of a knot in
 * time. `k` numbers the draws of one purpose for one index; `gauss2(k)`
 * uses draws 2k and 2k + 1, and `gauss(k)` the first of that pair.
 */

import type { Vec } from './types.ts';

const TAU = Math.PI * 2;

// Purposes of the random streams.
export const P_AIM = 1;
export const P_TIMING = 2;
export const P_BOW = 3;
export const P_FLOW = 4;
export const P_GUESS = 5;
export const P_SPIN = 6;
export const P_KEYS = 8;
export const P_HOLD = 9;
export const P_FOLLOW = 10;
export const P_TREMOR = 11;
export const P_DWELL = 12;
export const P_JITTER = 14;
export const P_STYLE = 15;
export const P_IDLE = 16;
export const P_FRAME = 17;

/** Deterministic random in [0, 1) for (seed, object index, purpose, k). */
export function naturalRandom(seed: number, index: number, purpose: number, k = 0): number {
  let h =
    (Math.imul(seed | 0, 0x9e3779b1) ^
      Math.imul(index + 1, 0x85ebca77) ^
      Math.imul(purpose + 1, 0xc2b2ae3d) ^
      Math.imul(k + 1, 0x27d4eb2f)) |
    0;
  // mulberry32 finaliser, twice
  for (let r = 0; r < 2; r++) {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    h = t ^ (t >>> 14);
  }
  return (h >>> 0) / 4294967296;
}

/** Standard normal pair (Box-Muller). */
export function gauss2(seed: number, index: number, purpose: number, k = 0): Vec {
  const u = Math.max(1e-9, naturalRandom(seed, index, purpose, 2 * k));
  const v = naturalRandom(seed, index, purpose, 2 * k + 1);
  const r = Math.sqrt(-2 * Math.log(u));
  return [r * Math.cos(TAU * v), r * Math.sin(TAU * v)];
}

/** One standard normal number. */
export function gauss(seed: number, index: number, purpose: number, k = 0): number {
  return gauss2(seed, index, purpose, k)[0];
}
