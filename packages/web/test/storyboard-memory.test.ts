// The decoded files of a storyboard's samples, counted against the studio's media memory.
import { describe, expect, it } from 'vitest';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import { mediaMemory } from '../src/render/media/media-memory.ts';
import { StoryboardMemory } from '../src/studio/preview/storyboard-memory.ts';

/** A decoded file of `frames` frames on `channels` channels. */
function pcm(frames: number, channels = 1): Pcm {
  return {
    sampleRate: 48_000,
    channels: Array.from({ length: channels }, () => new Float32Array(frames)),
  };
}

describe("the memory of a storyboard's samples", () => {
  it('counts each file once, however often it is handed over, and lets all of it go', () => {
    const before = mediaMemory.reserved;
    const memory = new StoryboardMemory();
    memory.count('a.wav', pcm(1000, 2));
    memory.count('a.wav', pcm(1000, 2));
    expect(mediaMemory.reserved - before).toBe(2 * 1000 * 4);
    memory.count('b.wav', pcm(500));
    expect(mediaMemory.reserved - before).toBe(2 * 1000 * 4 + 500 * 4);
    memory.release();
    expect(mediaMemory.reserved).toBe(before);
    // Nothing is counted once it is let go.
    memory.count('c.wav', pcm(100));
    expect(mediaMemory.reserved).toBe(before);
  });

  it('keeps the counts of two mixes apart', () => {
    const before = mediaMemory.reserved;
    const one = new StoryboardMemory();
    const two = new StoryboardMemory();
    one.count('a.wav', pcm(100));
    two.count('a.wav', pcm(100));
    expect(mediaMemory.reserved - before).toBe(2 * 100 * 4);
    one.release();
    expect(mediaMemory.reserved - before).toBe(100 * 4);
    two.release();
    expect(mediaMemory.reserved).toBe(before);
  });
});
