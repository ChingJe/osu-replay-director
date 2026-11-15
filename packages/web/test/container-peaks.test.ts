import { describe, expect, it } from 'vitest';
import { shownWindows } from '../src/studio/timeline/wave/container-peaks.ts';
import { WaveformStore } from '../src/studio/timeline/wave/wave-store.ts';
import type { WaveSource } from '../src/studio/timeline/wave/wave-store.ts';
import { WINDOW_FRAMES } from '../src/render/media/sparse-pcm.ts';

const RATE = 48_000;
/** The length of a window, ms. */
const WINDOW_MS = (WINDOW_FRAMES * 1000) / RATE;

describe('the windows a clip shows', () => {
  it('are those its part of the file lies in', () => {
    expect(shownWindows({ inPoint: 0, duration: 1000, loop: false }, RATE, 10, 100_000)).toEqual([
      0,
    ]);
    expect(
      shownWindows({ inPoint: WINDOW_MS - 100, duration: 300, loop: false }, RATE, 10, 100_000),
    ).toEqual([0, 1]);
    // Far into a long file: only the windows of the part.
    expect(
      shownWindows({ inPoint: 5_021_000, duration: 30_000, loop: false }, RATE, 700, 7_200_000),
    ).toEqual([459, 460, 461, 462]);
  });

  it('stop at the end of the track, and wrap for a clip that loops', () => {
    expect(shownWindows({ inPoint: 0, duration: 999_999, loop: false }, RATE, 2, 20_000)).toEqual([
      0, 1,
    ]);
    // A loop shown for longer than the file plays all of it; one that wraps plays its end and its start.
    expect(shownWindows({ inPoint: 0, duration: 99_999, loop: true }, RATE, 3, 30_000)).toEqual([
      0, 1, 2,
    ]);
    expect(
      shownWindows({ inPoint: 25_000, duration: 10_000, loop: true }, RATE, 3, 30_000),
    ).toEqual([0, 2]);
  });
});

describe('the waveform store with peaks made another way', () => {
  it('asks the source for its peaks and keeps them, not decoding anything whole', async () => {
    const store = new WaveformStore(() => null);
    let asked = 0;
    let loaded = 0;
    const source: WaveSource = {
      key: 'file',
      load: async () => {
        loaded++;
        return null;
      },
      loadPeaks: async () => {
        asked++;
        return { binMs: 10.7, peaks: Float32Array.of(0.5, 1), durationMs: 21.4 };
      },
    };
    let ready = 0;
    expect(store.get(source, () => ready++)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ready).toBe(1);
    const answer = store.get(source, () => ready++);
    expect(answer).toMatchObject({ binMs: 10.7 });
    expect(asked).toBe(1);
    expect(loaded).toBe(0);
    // A source whose peaks cannot be made fails, and is not asked again.
    const failing: WaveSource = {
      key: 'none',
      load: async () => null,
      loadPeaks: async () => null,
    };
    store.get(failing, () => ready++);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.get(failing, () => ready++)).toBe('failed');
  });
});
