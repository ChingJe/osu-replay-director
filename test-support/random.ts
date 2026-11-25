/** A seeded random number generator: answers numbers in [0, 1). */
export type Rng = () => number;

/** A small seeded generator (mulberry32): the same seed always gives the same sequence. */
export function random(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A linear congruential generator: a cheaper, coarser sequence than `random`, also seeded. */
export function lcg(seed: number): Rng {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}
