import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DISPLAY_RATES,
  PREVIEW_MAX_RATE,
  previewRateOf,
  rateFromIntervals,
} from '../src/studio/preview/display-rate.ts';
import { videoKey } from '../src/studio/preview/video-key.ts';
import { DEFAULT_EXPORT_PREFS } from '../src/prefs/export-prefs.ts';

describe('rateFromIntervals', () => {
  it('snaps the gaps of a display to its rate', () => {
    expect(rateFromIntervals(Array(20).fill(16.67))).toBe(60);
    expect(rateFromIntervals(Array(20).fill(6.94))).toBe(144);
  });

  it('never settles below 60', () => {
    expect(rateFromIntervals(Array(20).fill(33.3))).toBe(60);
    expect(Math.min(...DISPLAY_RATES)).toBe(60);
  });

  it('is not pulled down by stalls', () => {
    expect(rateFromIntervals([...Array(18).fill(16.7), 120, 250])).toBe(60);
  });

  it('reads nothing from too few or unusable gaps', () => {
    expect(rateFromIntervals([])).toBeNull();
    expect(rateFromIntervals([16.7, 16.7])).toBeNull();
    expect(rateFromIntervals(Array(20).fill(Number.NaN))).toBeNull();
  });
});

describe('previewRateOf', () => {
  it('draws at 60 on a 60 Hz display', () => {
    expect(previewRateOf(60)).toBe(60);
  });

  it('draws at 60 on fast displays', () => {
    expect(previewRateOf(144)).toBe(60);
    expect(previewRateOf(240)).toBe(60);
    expect(PREVIEW_MAX_RATE).toBe(60);
  });
});

describe('the picture a preview is made for', () => {
  it('does not depend on the export frame rate', () => {
    const video = DEFAULT_EXPORT_PREFS.video;
    expect(videoKey({ ...video, fps: 30 })).toBe(videoKey({ ...video, fps: 60 }));
  });

  it('still depends on the size and the blur', () => {
    const video = DEFAULT_EXPORT_PREFS.video;
    expect(videoKey({ ...video, width: video.width + 2 })).not.toBe(videoKey(video));
    expect(
      videoKey({
        ...video,
        motionBlur: { ...video.motionBlur, enabled: !video.motionBlur.enabled },
      }),
    ).not.toBe(videoKey(video));
  });
});

describe('the measuring of the display', () => {
  let visibility: 'visible' | 'hidden';
  const visibilityListeners: (() => void)[] = [];
  /** The gap between the animation frames the fake display delivers, ms; null: none come. */
  let gap: number | null;
  let now: number;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    visibility = 'hidden';
    visibilityListeners.length = 0;
    gap = 16.67;
    now = 0;
    let next = 1;
    const pending = new Map<number, (time: number) => void>();
    vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => {
      const id = next++;
      pending.set(id, callback);
      if (gap !== null) {
        setTimeout(() => {
          const run = pending.get(id);
          if (run === undefined) return;
          pending.delete(id);
          now += gap ?? 0;
          run(now);
        }, gap ?? 0);
      }
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => void pending.delete(id));
    vi.stubGlobal('document', {
      get visibilityState() {
        return visibility;
      },
      addEventListener: (_type: string, listener: () => void) => visibilityListeners.push(listener),
      removeEventListener: (_type: string, listener: () => void) => {
        const at = visibilityListeners.indexOf(listener);
        if (at >= 0) visibilityListeners.splice(at, 1);
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const load = () => import('../src/studio/preview/display-rate.ts');

  it('assumes 60 until it has measured, then reports the display rate', async () => {
    gap = 1000 / 144;
    const rate = await load();
    expect(rate.currentDisplayRate()).toBe(60);
    const done = rate.startDisplayProbe();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(rate.currentDisplayRate()).toBe(144);
  });

  it('measures once: a second start does not run it again', async () => {
    const rate = await load();
    const first = rate.startDisplayProbe();
    expect(rate.startDisplayProbe()).toBe(first);
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    const calls = vi.fn();
    vi.stubGlobal('requestAnimationFrame', calls);
    await rate.startDisplayProbe();
    expect(calls).not.toHaveBeenCalled();
  });

  it('gives up after its limit when no frames come, and stops asking for frames', async () => {
    gap = null;
    const rate = await load();
    const done = rate.startDisplayProbe();
    await vi.advanceTimersByTimeAsync(700);
    await done;
    expect(rate.currentDisplayRate()).toBe(60);
    const calls = vi.fn();
    vi.stubGlobal('requestAnimationFrame', calls);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).not.toHaveBeenCalled();
  });

  it('does not keep the fallback: it measures again when the window becomes visible', async () => {
    gap = null;
    const rate = await load();
    const done = rate.startDisplayProbe();
    await vi.advanceTimersByTimeAsync(700);
    await done;
    expect(visibilityListeners).toHaveLength(1);
    // Shown, with frames coming now.
    gap = 1000 / 120;
    visibility = 'visible';
    for (const listener of [...visibilityListeners]) listener();
    await vi.advanceTimersByTimeAsync(1000);
    expect(rate.currentDisplayRate()).toBe(120);
    expect(visibilityListeners).toHaveLength(0);
  });
});
