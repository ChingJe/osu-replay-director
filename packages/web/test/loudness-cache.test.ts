import { describe, expect, it } from 'vitest';
import { LOUDNESS_CACHE_SIZE, LoudnessCache } from '../src/studio/preview/loudness-cache.ts';

const measure = (lufs: number) => ({ integratedLufs: lufs, samplePeak: 0.5 });

describe('the loudness cache', () => {
  it('keeps what was set, by key', () => {
    const cache = new LoudnessCache();
    cache.set('a', measure(-20));
    cache.set('b', measure(-18));
    expect(cache.get('a')).toEqual(measure(-20));
    expect(cache.get('b')).toEqual(measure(-18));
    expect(cache.get('c')).toBeUndefined();
  });

  it('holds eight mixes, and lets go of the one used the longest ago', () => {
    expect(LOUDNESS_CACHE_SIZE).toBe(8);
    const cache = new LoudnessCache();
    for (let i = 0; i < 8; i++) cache.set(`k${i}`, measure(-i));
    // k0 is the oldest, but using it makes k1 the oldest.
    expect(cache.get('k0')).toBeDefined();
    cache.set('new', measure(-30));
    expect(cache.count).toBe(8);
    expect(cache.get('k1')).toBeUndefined();
    expect(cache.get('k0')).toBeDefined();
    expect(cache.get('new')).toBeDefined();
  });

  it('keeps one entry per key when it is set again', () => {
    const cache = new LoudnessCache(2);
    cache.set('a', measure(-20));
    cache.set('a', measure(-21));
    expect(cache.count).toBe(1);
    expect(cache.get('a')).toEqual(measure(-21));
  });
});
