import { describe, expect, it } from 'vitest';
import {
  DISPLAY_RATES,
  FALLBACK_RATE,
  rateFromIntervals,
} from '../src/studio/preview/display-rate.ts';
import { videoKey } from '../src/studio/preview/preview-host.ts';
import { DEFAULT_EXPORT_PREFS } from '../src/prefs/export-prefs.ts';

describe('rateFromIntervals', () => {
  it('snaps the gaps of a display to its rate', () => {
    expect(rateFromIntervals(Array(20).fill(16.67))).toBe(60);
    expect(rateFromIntervals(Array(20).fill(6.94))).toBe(144);
    expect(rateFromIntervals(Array(20).fill(33.3))).toBe(30);
  });

  it('is not pulled down by stalls', () => {
    const gaps = [...Array(18).fill(16.7), 120, 250];
    expect(rateFromIntervals(gaps)).toBe(60);
  });

  it('falls back when nothing was measured', () => {
    expect(rateFromIntervals([])).toBe(FALLBACK_RATE);
    expect(rateFromIntervals([0, Number.NaN])).toBe(FALLBACK_RATE);
  });

  it('only returns known rates', () => {
    expect(DISPLAY_RATES).toContain(rateFromIntervals([13.2, 13.4, 13.1]));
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
