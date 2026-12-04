// The studio's memory limit and what is counted against it besides the caches: the textures of
// the skins a video draws (`reserve`).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mediaMemory } from '../src/render/media/media-memory.ts';

const MIB = 1024 * 1024;
const limit = mediaMemory.limit;

afterEach(() => {
  mediaMemory.reserve('a', 0);
  mediaMemory.reserve('b', 0);
  mediaMemory.setLimit(limit);
});

describe('the memory reserved for skins', () => {
  it('takes from what the caches share, in proportion, and gives it back when let go', () => {
    mediaMemory.setLimit(1000 * MIB);
    const whole = mediaMemory.budget('frames');
    mediaMemory.reserve('a', 200 * MIB);
    mediaMemory.reserve('b', 100 * MIB);
    expect(mediaMemory.reserved).toBe(300 * MIB);
    expect(mediaMemory.budget('frames')).toBe(Math.floor(whole * 0.7));
    mediaMemory.reserve('a', 0);
    expect(mediaMemory.budget('frames')).toBe(Math.floor(whole * 0.9));
    mediaMemory.reserve('b', 0);
    expect(mediaMemory.budget('frames')).toBe(whole);
  });

  it('leaves the caches at least half of the limit, whatever is reserved', () => {
    mediaMemory.setLimit(1000 * MIB);
    const whole = mediaMemory.budget('decoders');
    mediaMemory.reserve('a', 900 * MIB);
    expect(mediaMemory.budget('decoders')).toBe(Math.floor(whole / 2));
  });

  it('tells the listeners when a reservation changes, and not when it stays', () => {
    const listener = vi.fn();
    const stop = mediaMemory.onChange(listener);
    mediaMemory.reserve('a', 10 * MIB);
    mediaMemory.reserve('a', 10 * MIB);
    expect(listener).toHaveBeenCalledTimes(1);
    mediaMemory.reserve('a', 0);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });
});
