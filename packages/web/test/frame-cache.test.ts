import { describe, expect, it, vi } from 'vitest';
import { windowAssetMedia } from '../src/render/media/asset-media.ts';
import { mediaMemory } from '../src/render/media/media-memory.ts';
import { FrameCache } from '../src/render/media/frame-cache.ts';
import type { FrameOwner } from '../src/render/media/frame-cache.ts';

/** An owner that shows frame `shownFrame` and records the frames the cache let go of. */
function owner(shownFrame: number | null = null): FrameOwner & { forgotten: number[] } {
  const forgotten: number[] = [];
  return {
    shows: (index) => index === shownFrame,
    forgotten,
    forget: (index) => void forgotten.push(index),
  };
}

describe('the decoded frames kept within a budget', () => {
  it('lets go of the least recently used frames past the budget', () => {
    const cache = new FrameCache(30);
    const video = owner();
    for (let index = 0; index < 5; index++) cache.add(video, index, 10);
    expect(video.forgotten).toEqual([0, 1]);
    expect(cache.bytes).toBe(30);
    cache.touch(video, 2);
    cache.add(video, 5, 10);
    expect(video.forgotten).toEqual([0, 1, 3]);
  });

  it('never lets go of the frame on show, nor of the frames an export draws, whatever the budget', () => {
    const cache = new FrameCache(1);
    const video = owner(0);
    cache.pin([{ owner: video, index: 1 }]);
    for (let index = 0; index < 4; index++) cache.add(video, index, 10);
    expect(video.forgotten).toEqual([2, 3]);
    expect(cache.bytes).toBe(20);
  });

  it('takes its budget from a function, so that a limit lowered later applies at the next trim', () => {
    let budget = 100;
    const cache = new FrameCache(() => budget);
    const video = owner(9);
    for (let index = 0; index < 10; index++) cache.add(video, index, 10);
    expect(video.forgotten).toEqual([]);
    expect(cache.budget).toBe(100);
    budget = 40;
    expect(cache.budget).toBe(40);
    // Nothing goes until the cache is asked to settle (the media memory does, at once, on a change).
    expect(cache.bytes).toBe(100);
    cache.trim();
    expect(cache.bytes).toBe(40);
    // The least recently used went, and the frame on show stayed.
    expect(video.forgotten).toEqual([0, 1, 2, 3, 4, 5]);
    expect(video.forgotten).not.toContain(9);
  });
});

describe('the window’s decoded frames and the media memory limit', () => {
  it('are trimmed at once when the limit is lowered, and not when it is set to what it was', () => {
    const media = windowAssetMedia();
    const trim = vi.spyOn(media, 'trim');
    const before = mediaMemory.limit;
    try {
      mediaMemory.setLimit(before);
      expect(trim).not.toHaveBeenCalled();
      mediaMemory.setLimit(before / 2);
      expect(trim).toHaveBeenCalledTimes(1);
    } finally {
      mediaMemory.setLimit(before);
      trim.mockRestore();
    }
  });
});
