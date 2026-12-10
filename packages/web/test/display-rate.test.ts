import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DISPLAY_RATES,
  previewRateOf,
  rateFromIntervals,
} from '../src/studio/preview/display-rate.ts';
import { videoKey } from '../src/studio/preview/video-key.ts';
import type { PreviewRateChoice } from '../src/prefs/performance-prefs.ts';
import { DEFAULT_EXPORT_PREFS } from '../src/prefs/export-prefs.ts';

describe('rateFromIntervals', () => {
  it('snaps the gaps of a display to its rate', () => {
    expect(rateFromIntervals(Array(20).fill(16.67))).toBe(60);
    expect(rateFromIntervals(Array(20).fill(6.94))).toBe(144);
  });

  it('starts its list at 60: a slower display is read as 60', () => {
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
  const rates = (choice: PreviewRateChoice, display: number, exportFps: number | null) =>
    previewRateOf(choice, display, exportFps);

  it.each([60, 144, 240])('draws at the fixed rate chosen on a %i Hz display', (display) => {
    for (const exportFps of [30, 60, null]) {
      expect(rates(30, display, exportFps)).toBe(30);
      expect(rates(60, display, exportFps)).toBe(60);
    }
  });

  it.each([60, 144, 240])(
    'follows the display on a %i Hz display, whatever the export',
    (display) => {
      for (const exportFps of [30, 60, null]) {
        expect(rates('display', display, exportFps)).toBe(display);
      }
    },
  );

  it.each([60, 144, 240])('follows the export on a %i Hz display', (display) => {
    expect(rates('export', display, 30)).toBe(30);
    expect(rates('export', display, 60)).toBe(60);
    expect(rates('export', display, 120)).toBe(120);
  });

  it('takes 60 for the export where there is no export (the player)', () => {
    expect(rates('export', 144, null)).toBe(60);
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

  it('tells a listener when the measured rate changes, until its signal aborts', async () => {
    gap = 1000 / 144;
    const rate = await load();
    const heard = vi.fn();
    const stop = new AbortController();
    rate.onDisplayRateChange(heard, stop.signal);
    const done = rate.startDisplayProbe();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('does not tell a listener of a measuring that leaves the rate read unchanged (a pinned rate)', async () => {
    gap = 1000 / 144;
    vi.stubGlobal('__ORD_TEST_HOOKS__', true);
    vi.stubGlobal('window', { __ordTestPreviewRate: 144 });
    const rate = await load();
    const heard = vi.fn();
    rate.onDisplayRateChange(heard, new AbortController().signal);
    const done = rate.startDisplayProbe();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(rate.currentDisplayRate()).toBe(144);
    expect(heard).not.toHaveBeenCalled();
  });

  it('does not tell an aborted listener', async () => {
    gap = 1000 / 144;
    const rate = await load();
    const heard = vi.fn();
    const stop = new AbortController();
    rate.onDisplayRateChange(heard, stop.signal);
    stop.abort();
    const done = rate.startDisplayProbe();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(heard).not.toHaveBeenCalled();
  });

  describe('when the window moves to another display', () => {
    let place: { width: number; availLeft: number };

    beforeEach(() => {
      place = { width: 1920, availLeft: 0 };
      vi.stubGlobal('screen', {
        get width() {
          return place.width;
        },
        height: 1080,
        availWidth: 1920,
        availHeight: 1040,
        get availLeft() {
          return place.availLeft;
        },
        availTop: 0,
      });
      vi.stubGlobal('devicePixelRatio', 1);
      visibility = 'visible';
    });

    async function measured(hz: number) {
      gap = 1000 / hz;
      const rate = await load();
      const stop = rate.watchDisplayChanges();
      const done = rate.startDisplayProbe();
      await vi.advanceTimersByTimeAsync(1000);
      await done;
      return { rate, stop };
    }

    it('measures again once the window has rested on a display with another rate', async () => {
      const { rate, stop } = await measured(144);
      expect(rate.currentDisplayRate()).toBe(144);
      place.availLeft = 1920;
      gap = 1000 / 60;
      // One look sees the move, the next sees it rested, and the measuring takes a moment.
      await vi.advanceTimersByTimeAsync(6000);
      expect(rate.currentDisplayRate()).toBe(60);
      stop();
    });

    it('keeps the higher of two readings: a busy machine only makes gaps longer', async () => {
      const { rate, stop } = await measured(144);
      place.width = 2560;
      // The first reading after the move is made while every frame is late; the second is true.
      gap = 1000 / 60;
      // The first reading is over by 3 s, the second starts after 3.4 s.
      setTimeout(() => (gap = 1000 / 144), 3000);
      await vi.advanceTimersByTimeAsync(8000);
      expect(rate.currentDisplayRate()).toBe(144);
      stop();
    });

    it('does not let a late second reading lower a good first one', async () => {
      const { rate, stop } = await measured(144);
      place.width = 2560;
      setTimeout(() => (gap = 1000 / 60), 3000);
      await vi.advanceTimersByTimeAsync(8000);
      expect(rate.currentDisplayRate()).toBe(144);
      stop();
    });

    it('retries when the window shows if nothing was ever measured and the re-measure reads nothing', async () => {
      gap = null;
      const rate = await load();
      const stop = rate.watchDisplayChanges();
      place.width = 2560;
      await vi.advanceTimersByTimeAsync(7000);
      expect(rate.currentDisplayRate()).toBe(60);
      expect(visibilityListeners).toHaveLength(1);
      stop();
    });

    it('does not measure while nothing about the display changes', async () => {
      const { stop } = await measured(144);
      const frames = vi.fn();
      vi.stubGlobal('requestAnimationFrame', frames);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(frames).not.toHaveBeenCalled();
      stop();
    });

    it('waits for a window that is still being moved', async () => {
      const { stop } = await measured(144);
      const frames = vi.fn();
      vi.stubGlobal('requestAnimationFrame', frames);
      for (let step = 1; step <= 4; step++) {
        place.availLeft = step * 100;
        await vi.advanceTimersByTimeAsync(1000);
      }
      expect(frames).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(frames).toHaveBeenCalledTimes(1);
      stop();
    });

    it('keeps the rate it knows when the new measuring reads nothing', async () => {
      const { rate, stop } = await measured(144);
      place.width = 2560;
      gap = null;
      await vi.advanceTimersByTimeAsync(5000);
      expect(rate.currentDisplayRate()).toBe(144);
      // It did not register for the next visible window either: that is for a first measuring.
      expect(visibilityListeners).toHaveLength(0);
      stop();
    });

    it('does not look while the window is hidden', async () => {
      const { stop } = await measured(144);
      visibility = 'hidden';
      place.availLeft = 1920;
      const frames = vi.fn();
      vi.stubGlobal('requestAnimationFrame', frames);
      await vi.advanceTimersByTimeAsync(5000);
      expect(frames).not.toHaveBeenCalled();
      stop();
    });
  });
});
