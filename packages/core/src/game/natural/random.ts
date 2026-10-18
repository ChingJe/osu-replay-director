/**
 * The natural cursor's randomness: deterministic numbers keyed by (seed, the
 * object's index in the whole beatmap, purpose), so that a part of a map
 * computed alone matches the whole map.
 */

import type { Vec } from './types.ts';

const TAU = Math.PI * 2;

// Purposes of the random streams.
export const P_AIM = 1;
export const P_STACK = 2;
export const P_BOW = 3;
export const P_WOBBLE = 4;
export const P_DRIFT = 5;
export const P_SPIN = 6;
export const P_WANDER = 7;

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
export function gauss2(seed: number, index: number, purpose: number): Vec {
  const u = Math.max(1e-9, naturalRandom(seed, index, purpose, 0));
  const v = naturalRandom(seed, index, purpose, 1);
  const r = Math.sqrt(-2 * Math.log(u));
  return [r * Math.cos(TAU * v), r * Math.sin(TAU * v)];
}
