/** The timeline's zoom limits and the point a toolbar zoom keeps still. */
import { describe, expect, it } from 'vitest';
import {
  AXIS_PAD,
  TimeAxis,
  ZOOM,
  clampZoom,
  zoomAnchorX,
  zoomRange,
} from '../src/studio/timeline/axis.ts';

const MINUTE = 60_000;

describe('zoomRange', () => {
  it('keeps the usual lowest zoom for a video that fits at it', () => {
    expect(zoomRange(10 * MINUTE, 1700).min).toBe(ZOOM.min);
    expect(zoomRange(5000, 1700).max).toBe(ZOOM.max);
  });

  it('goes lower for a long video, so that it can be fitted whole', () => {
    const range = zoomRange(25 * MINUTE, 1700);
    expect(range.min).toBeLessThan(ZOOM.min);
    // The fit is the lowest, and shows the whole video in the width.
    expect(TimeAxis.fit(25 * MINUTE, 1700)).toBe(range.min);
    expect(25 * MINUTE * range.min + 2 * AXIS_PAD).toBeLessThanOrEqual(1700 + 1e-6);
    expect(clampZoom(range.min / 10, range)).toBe(range.min);
  });

  it('holds for any length and any width', () => {
    for (const total of [1000, 5 * MINUTE, 60 * MINUTE, 600 * MINUTE]) {
      for (const width of [200, 900, 3000]) {
        const { min, max } = zoomRange(total, width);
        expect(TimeAxis.fit(total, width)).toBeGreaterThanOrEqual(min);
        expect(min).toBeLessThanOrEqual(max);
      }
    }
  });
});

describe('zoomAnchorX', () => {
  const view = { scrollLeft: 1000, width: 800, headW: 232 };

  it('keeps the playhead still when the lanes show it', () => {
    expect(zoomAnchorX(1500, view)).toBe(1500);
  });

  it('takes the middle of the lanes shown when the playhead is out of them', () => {
    expect(zoomAnchorX(100, view)).toBe(1000 + 232 + (800 - 232) / 2);
    expect(zoomAnchorX(5000, view)).toBe(1000 + 232 + (800 - 232) / 2);
    // Over the head column does not count as shown.
    expect(zoomAnchorX(1100, view)).toBe(1000 + 232 + (800 - 232) / 2);
  });
});
