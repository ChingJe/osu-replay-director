import { describe, expect, it } from 'vitest';
import { DEFAULT_MEDIA_MEMORY_BYTES, mediaMemory } from '../src/render/media/media-memory.ts';
import type { WindowOwner } from '../src/render/media/window-cache.ts';
import { WindowCache, windowCache } from '../src/render/media/window-cache.ts';

const MB = 1024 * 1024;

/** An owner that records the windows the cache let go of. */
function owner(): WindowOwner & { forgotten: number[] } {
  const forgotten: number[] = [];
  return { forgotten, forget: (window) => void forgotten.push(window) };
}

/** Has `track` ask for and decode `windows`, 4 MB each, in order. */
function fill(cache: WindowCache, track: WindowOwner, windows: number[]): void {
  for (const w of windows) {
    cache.focus(track, w);
    cache.add(track, w, 4 * MB);
  }
}

describe('the decoded sound windows kept within a budget', () => {
  it('keeps everything while it fits', () => {
    const cache = new WindowCache(() => 40 * MB);
    const a = owner();
    fill(cache, a, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(cache.bytes).toBe(40 * MB);
    expect(a.forgotten).toEqual([]);
  });

  it('lets go of the windows farthest from the focus first, and holds the budget', () => {
    const cache = new WindowCache(() => 16 * MB);
    const a = owner();
    fill(cache, a, [0, 1, 2, 3, 4, 5]);
    // The focus is the last window asked for: 5. The farthest go first.
    expect(a.forgotten).toEqual([0, 1]);
    expect(cache.bytes).toBe(16 * MB);
    // A jump back: the focus moves to 0, and the window farthest from it (5) goes.
    cache.focus(a, 0);
    cache.add(a, 0, 4 * MB);
    expect(a.forgotten.slice(2)).toEqual([5]);
    expect(cache.bytes).toBe(16 * MB);
  });

  it('never lets go of the window asked for last, however small the budget', () => {
    const cache = new WindowCache(() => 1);
    const a = owner();
    const b = owner();
    fill(cache, a, [0, 1, 2]);
    fill(cache, b, [7, 8]);
    expect(a.forgotten.sort()).toEqual([0, 1]);
    expect(b.forgotten).toEqual([7]);
    // What is left is the two focus windows: over the budget, and no window that is being read.
    expect(cache.bytes).toBe(8 * MB);
  });

  it('takes windows from the track asked for least recently before the one playing', () => {
    const cache = new WindowCache(() => 24 * MB);
    const idle = owner();
    const playing = owner();
    fill(cache, idle, [0, 1, 2]);
    fill(cache, playing, [10, 11, 12]);
    // The playing track goes on: one more window is over the budget.
    cache.focus(playing, 13);
    cache.add(playing, 13, 4 * MB);
    expect(playing.forgotten).toEqual([]);
    expect(idle.forgotten).toEqual([0]);
    // And the next, while the idle track still has windows besides its focus.
    cache.focus(playing, 14);
    cache.add(playing, 14, 4 * MB);
    expect(idle.forgotten).toEqual([0, 1]);
    expect(playing.forgotten).toEqual([]);
  });

  it('goes on to the playing track once the idle ones hold only their focus window', () => {
    const cache = new WindowCache(() => 12 * MB);
    const idle = owner();
    const playing = owner();
    fill(cache, idle, [0]);
    fill(cache, playing, [10, 11, 12, 13]);
    expect(idle.forgotten).toEqual([]);
    expect(playing.forgotten).toEqual([10, 11]);
    expect(cache.bytes).toBe(12 * MB);
  });

  it('lets go of a closed track’s windows at once', () => {
    const cache = new WindowCache(() => 100 * MB);
    const a = owner();
    fill(cache, a, [0, 1]);
    cache.drop(a);
    expect(cache.bytes).toBe(0);
    expect(a.forgotten).toEqual([]);
  });

  it('counts a window decoded again once', () => {
    const cache = new WindowCache(() => 100 * MB);
    const a = owner();
    fill(cache, a, [0, 0, 0]);
    expect(cache.bytes).toBe(4 * MB);
  });
});

describe('the one limit the budgets are taken from', () => {
  it('trims the shared window cache at once when the limit is lowered, and applies live', () => {
    const before = mediaMemory.limit;
    const a = owner();
    try {
      mediaMemory.setLimit(DEFAULT_MEDIA_MEMORY_BYTES);
      const held = windowCache.bytes;
      // Windows worth 70 % of the windows' share, in the shared cache.
      const room = mediaMemory.budget('windows') - held;
      const count = Math.floor(room / (4 * MB));
      fill(
        windowCache,
        a,
        Array.from({ length: count }, (_, i) => i),
      );
      expect(a.forgotten).toEqual([]);
      // Lowering the limit lets go of the windows far from the focus, with no further addition.
      mediaMemory.setLimit(DEFAULT_MEDIA_MEMORY_BYTES / 4);
      expect(a.forgotten.length).toBeGreaterThan(0);
      expect(windowCache.bytes).toBeLessThanOrEqual(mediaMemory.budget('windows') + 4 * MB);
      expect(a.forgotten).not.toContain(count - 1);
    } finally {
      windowCache.drop(a);
      mediaMemory.setLimit(before);
    }
  });

  it('takes the budget of the style thumbnails from the limit, live', () => {
    const before = mediaMemory.limit;
    try {
      mediaMemory.setLimit(DEFAULT_MEDIA_MEMORY_BYTES);
      expect(mediaMemory.budget('stills')).toBe(96 * MB);
      let told = 0;
      const off = mediaMemory.onChange(() => told++);
      mediaMemory.setLimit(DEFAULT_MEDIA_MEMORY_BYTES * 2);
      off();
      expect(told).toBe(1);
      expect(mediaMemory.budget('stills')).toBe(192 * MB);
    } finally {
      mediaMemory.setLimit(before);
    }
  });

  it('shares the limit among the caches', () => {
    const before = mediaMemory.limit;
    try {
      mediaMemory.setLimit(1000 * MB);
      const total =
        mediaMemory.budget('frames') +
        mediaMemory.budget('blocks') +
        mediaMemory.budget('decoders') +
        mediaMemory.budget('windows') +
        mediaMemory.budget('mixWindows') +
        mediaMemory.budget('stills') +
        mediaMemory.budget('shapes');
      expect(Math.abs(total - 1000 * MB)).toBeLessThan(4);
      // What each takes at the default limit: the video decoders keep a quarter, the smooth
      // pictures of the shapes an eighth and the style thumbnails a sixteenth.
      mediaMemory.setLimit(DEFAULT_MEDIA_MEMORY_BYTES);
      expect(mediaMemory.budget('decoders')).toBe(384 * MB);
      expect(mediaMemory.budget('shapes')).toBe(192 * MB);
      expect(mediaMemory.budget('stills')).toBe(96 * MB);
      expect(() => mediaMemory.setLimit(0)).toThrow(RangeError);
    } finally {
      mediaMemory.setLimit(before);
    }
  });
});
