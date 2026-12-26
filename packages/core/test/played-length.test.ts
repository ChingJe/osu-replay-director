/** How long a media file plays with one of its sound tracks, as the mix and the waveform both take it. */
import { describe, expect, it } from 'vitest';
import { playedMs } from '../src/media/index-file/window-size.ts';

const track = (startUs: number, outputFrames: number, primingFrames = 0) => ({
  startUs,
  sampleRate: 48_000,
  outputFrames,
  primingFrames,
});

describe('the length a file plays', () => {
  it('is its video length when it has a video, wherever its sound is', () => {
    expect(playedMs({ durationUs: 4_000_000 }, track(5_000_000, 96_000))).toBe(4000);
    expect(playedMs({ durationUs: 4_000_000 }, undefined)).toBe(4000);
  });

  it('ends at the last kept sample of a sound alone, the time before its start included', () => {
    expect(playedMs(null, track(0, 96_000))).toBe(2000);
    expect(playedMs(null, track(5_000_000, 96_000))).toBe(7000);
    // AAC's 1,024 samples of delay are not played; the sound before 0 is cut.
    expect(playedMs(null, track(0, 96_000 + 1024, 1024))).toBe(2000);
    expect(playedMs(null, track(-500_000, 96_000))).toBe(1500);
  });

  it('is 0 without the track', () => {
    expect(playedMs(null, undefined)).toBe(0);
  });
});
