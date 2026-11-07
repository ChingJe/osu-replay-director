import { describe, expect, it } from 'vitest';
import { fitFades } from '../src/edit/clips.ts';

describe('fitFades', () => {
  it('leaves fades that fit as they are', () => {
    const fades = { fadeInMs: 300, fadeOutMs: 500 };
    fitFades(fades, 1000);
    expect(fades).toEqual({ fadeInMs: 300, fadeOutMs: 500 });
  });

  it('shortens the fade in to the length, then the fade out to what is left', () => {
    const fades = { fadeInMs: 5000, fadeOutMs: 700 };
    fitFades(fades, 1000);
    expect(fades).toEqual({ fadeInMs: 1000, fadeOutMs: 0 });
    const both = { fadeInMs: 600, fadeOutMs: 700 };
    fitFades(both, 1000);
    expect(both).toEqual({ fadeInMs: 600, fadeOutMs: 400 });
  });

  it('never leaves the two fades above the length, not even by a rounding error', () => {
    // A pair where `length - fadeIn` rounds up so that the sum passes the length by an ulp.
    const naive = (fadeIn: number, fadeOut: number, length: number): number => {
      const a = Math.min(fadeIn, length);
      return a + Math.min(fadeOut, length - a);
    };
    let overshot = 0;
    // mulberry32: a small seeded generator, so that the pairs are the same on every run.
    let seed = 12_345;
    const next32 = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    // Two draws fill all the bits of a double: fewer would hide the rounding.
    const random = (): number => next32() + next32() / 4_294_967_296;
    for (let n = 0; n < 20_000; n++) {
      const length = 100 + random() * 60_000;
      const fadeIn = random() * length;
      const fadeOut = length;
      if (naive(fadeIn, fadeOut, length) > length) overshot++;
      const fades = { fadeInMs: fadeIn, fadeOutMs: fadeOut };
      fitFades(fades, length);
      expect(fades.fadeInMs + fades.fadeOutMs).toBeLessThanOrEqual(length);
      expect(fades.fadeInMs).toBe(fadeIn);
      expect(length - (fades.fadeInMs + fades.fadeOutMs)).toBeLessThan(length * 1e-12);
    }
    // The naive clamp does overshoot for some of these pairs: the test would show nothing otherwise.
    expect(overshot).toBeGreaterThan(0);
  });
});
