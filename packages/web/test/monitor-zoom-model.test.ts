/** The monitor's zoom and pan: where the picture is for a zoom, and what the wheel and the menu make of it. */
import { describe, expect, it } from 'vitest';
import {
  FIT_VIEW,
  MAX_ZOOM,
  MIN_ZOOM,
  canPan,
  clampPan,
  fitWidth,
  fitZoom,
  panBy,
  scaleOf,
  transformOf,
  wheelZoom,
  zoomAround,
  zoomLabel,
  exceedsQuickPicture,
} from '../src/studio/monitor/monitor-zoom-model.ts';
import type { ZoomSizes } from '../src/studio/monitor/monitor-zoom-model.ts';

/** A 1000 × 600 area for a 1920 × 1080 picture: Fit is 1000 px wide (600 px tall would give 1066). */
const SIZES: ZoomSizes = {
  stage: { width: 1000, height: 600 },
  video: { width: 1920, height: 1080 },
  pixelRatio: 1,
};

describe('Fit', () => {
  it('is as large as the area lets the picture be, in its shape', () => {
    expect(fitWidth(SIZES)).toBeCloseTo(1000, 9);
    // A tall area: the width limits; a wide one: the height.
    expect(fitWidth({ ...SIZES, stage: { width: 1000, height: 400 } })).toBe(711);
    expect(fitWidth({ ...SIZES, stage: { width: 999.7, height: 600 } })).toBe(999);
  });

  it('is the zoom that picture width comes to, counting screen pixels', () => {
    expect(fitZoom(SIZES)).toBeCloseTo(1000 / 1920, 9);
    // On a screen with twice the pixels per CSS pixel the same area holds twice the pixels.
    expect(fitZoom({ ...SIZES, pixelRatio: 2 })).toBeCloseTo(2000 / 1920, 9);
  });
});

describe('zooming about a point', () => {
  it('keeps the point of the picture under the pointer where it is', () => {
    const view = zoomAround(FIT_VIEW, SIZES, 2, 300, -100);
    // At 200 % the picture is 3840 px wide: 3.84 times Fit.
    expect(scaleOf(view, SIZES)).toBeCloseTo(3.84, 9);
    // The point under (300, -100) was at (300, -100) / 1 from the centre of the Fit picture;
    // after the zoom it is at pan + 3.84 · that.
    expect(view.panX + 3.84 * 300).toBeCloseTo(300, 6);
    expect(view.panY + 3.84 * -100).toBeCloseTo(-100, 6);
  });

  it('keeps it through a second zoom of an already panned picture', () => {
    const first = zoomAround(FIT_VIEW, SIZES, 1, 200, 100);
    const second = zoomAround(first, SIZES, 2, 50, 20);
    const ratio = 2 / 1;
    expect(second.panX).toBeCloseTo(50 - (50 - first.panX) * ratio, 6);
    expect(second.panY).toBeCloseTo(20 - (20 - first.panY) * ratio, 6);
  });

  it('is Fit when the zoom is the one Fit comes to, and clamps to the least and the most', () => {
    expect(zoomAround(FIT_VIEW, SIZES, fitZoom(SIZES), 10, 10)).toEqual(FIT_VIEW);
    expect(zoomAround(FIT_VIEW, SIZES, 1000, 0, 0).zoom).toBe(MAX_ZOOM);
    expect(zoomAround(FIT_VIEW, SIZES, 0.0001, 0, 0).zoom).toBe(MIN_ZOOM);
  });

  it('may be smaller than Fit, and then the picture stays in the middle', () => {
    const view = zoomAround(FIT_VIEW, SIZES, 0.25, 400, 200);
    expect(view.zoom).toBe(0.25);
    expect(view).toMatchObject({ panX: 0, panY: 0 });
  });
});

describe('the pan', () => {
  it('cannot pull the picture off an edge', () => {
    // 100 %: 1920 × 1080 in a 1000 × 600 area: 460 and 240 px can be moved either way.
    const view = { zoom: 1, panX: 0, panY: 0 };
    expect(clampPan({ ...view, panX: 9999, panY: -9999 }, SIZES)).toEqual({
      zoom: 1,
      panX: 460,
      panY: -240,
    });
    expect(panBy(view, SIZES, 30, -10)).toEqual({ zoom: 1, panX: 30, panY: -10 });
    expect(panBy(view, SIZES, 1000, 0).panX).toBe(460);
  });

  it('has nothing to move at Fit or when the picture is smaller than the area', () => {
    expect(canPan(FIT_VIEW, SIZES)).toBe(false);
    expect(canPan({ zoom: 0.25, panX: 0, panY: 0 }, SIZES)).toBe(false);
    expect(canPan({ zoom: 1, panX: 0, panY: 0 }, SIZES)).toBe(true);
    expect(panBy(FIT_VIEW, SIZES, 50, 50)).toBe(FIT_VIEW);
  });

  it('is brought back inside when the area shrinks', () => {
    const view = { zoom: 1, panX: 460, panY: 240 };
    expect(clampPan(view, { ...SIZES, stage: { width: 1500, height: 900 } })).toEqual({
      zoom: 1,
      panX: 210,
      panY: 90,
    });
  });
});

describe('the wheel', () => {
  it('zooms in for a turn toward the screen and out for the other, by a step a notch', () => {
    expect(wheelZoom(1, -100)).toBeCloseTo(Math.exp(0.25), 9);
    expect(wheelZoom(1, 100)).toBeCloseTo(Math.exp(-0.25), 9);
    expect(wheelZoom(2, 0)).toBe(2);
  });

  it('takes a hard turn as at most four notches', () => {
    expect(wheelZoom(1, -100_000)).toBeCloseTo(Math.exp(1), 9);
  });
});

describe('the transform and the label', () => {
  it('scales the holder by how much larger than Fit the picture is, and moves it by the pan', () => {
    const view = { zoom: 1, panX: 12, panY: -8 };
    expect(transformOf(view, SIZES)).toBe(`translate(12px, -8px) scale(${1920 / 1000})`);
    expect(transformOf(FIT_VIEW, SIZES)).toBe('');
  });

  it('writes a zoom as a percentage', () => {
    expect(zoomLabel(0.5)).toBe('50%');
    expect(zoomLabel(4)).toBe('400%');
    expect(zoomLabel(1.375)).toBe('137.5%');
  });
});

describe('the lower resolution of a playing picture', () => {
  it('shows only once the picture is drawn larger than the one the preview plays', () => {
    // A 1080p video: the playing picture is the video's own size, so only a zoom past 100 % shows.
    expect(exceedsQuickPicture(1, { width: 1920, height: 1080 }, 1080)).toBe(false);
    expect(exceedsQuickPicture(0.5, { width: 1920, height: 1080 }, 1080)).toBe(false);
    expect(exceedsQuickPicture(1.01, { width: 1920, height: 1080 }, 1080)).toBe(true);
    // A 4K video plays at 1080 lines: from 50 % up a playing pixel covers more than a screen pixel.
    expect(exceedsQuickPicture(0.5, { width: 3840, height: 2160 }, 1080)).toBe(false);
    expect(exceedsQuickPicture(0.6, { width: 3840, height: 2160 }, 1080)).toBe(true);
    // The shorter side counts: an upright 1080 × 1920 video plays at its own size too.
    expect(exceedsQuickPicture(1, { width: 1080, height: 1920 }, 1080)).toBe(false);
    expect(exceedsQuickPicture(0.6, { width: 2160, height: 3840 }, 1080)).toBe(true);
    // A small video plays at its own size.
    expect(exceedsQuickPicture(1, { width: 1280, height: 720 }, 1080)).toBe(false);
  });
});
