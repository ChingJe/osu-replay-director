/**
 * The timeline's horizontal axis: video time to pixels at a zoom (px per ms), the ruler's ticks,
 * and the frame grid a time snaps to.
 */

/** Zoom limits, px per ms. The lower one is for a video of ordinary length; see {@link zoomRange}. */
export const ZOOM = Object.freeze({ min: 0.002, max: 1.5 });

/** Where the axis starts, px from the left of the lanes. */
export const AXIS_PAD = 12;

/** Ruler steps, ms. */
const STEPS = [
  10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000,
  600_000, 1_800_000,
];

export class TimeAxis {
  readonly pxPerMs: number;

  constructor(pxPerMs: number) {
    this.pxPerMs = pxPerMs;
  }

  /** The x (px from the axis start) of video time `ms`. */
  x(ms: number): number {
    return ms * this.pxPerMs;
  }

  /** The zoom that fits `total` ms in `width` px (never beyond the highest zoom). */
  static fit(total: number, width: number): number {
    return Math.min(ZOOM.max, Math.max(1, width - 2 * AXIS_PAD) / Math.max(1000, total));
  }
}

/**
 * The lowest and highest zoom for a video of `total` ms in `width` px of lanes. The lowest is
 * {@link ZOOM}'s, or the zoom that fits the whole video when that is lower, so that a video of
 * any length can be fitted.
 */
export function zoomRange(total: number, width: number): { min: number; max: number } {
  return { min: Math.min(ZOOM.min, TimeAxis.fit(total, width)), max: ZOOM.max };
}

/** `pxPerMs` kept within `range`. */
export function clampZoom(pxPerMs: number, range: { min: number; max: number }): number {
  return Math.min(range.max, Math.max(range.min, pxPerMs));
}

/**
 * The x (px from the left of the lanes' scrolled content) a toolbar or shortcut zoom keeps
 * still: the playhead's when the lanes show it, else the middle of the part shown. `x` is the
 * playhead's x in that content, `scrollLeft`, `width` and `headW` the lanes' view.
 */
export function zoomAnchorX(
  x: number,
  view: { scrollLeft: number; width: number; headW: number },
): number {
  const visible = x >= view.scrollLeft + view.headW && x <= view.scrollLeft + view.width;
  return visible ? x : view.scrollLeft + view.headW + (view.width - view.headW) / 2;
}

/**
 * Where the ruler ticks are for a zoom: a minor tick every `step` ms (at least 8 px apart, so the
 * count is bounded by the width drawn), a label every `label` ms (at least 64 px apart). Zooming
 * in gives finer ticks, down to the frame.
 */
export function rulerSteps(pxPerMs: number): { step: number; label: number } {
  const step = STEPS.find((candidate) => candidate * pxPerMs >= 8) ?? STEPS.at(-1)!;
  const label = STEPS.find((candidate) => candidate >= step && candidate * pxPerMs >= 64) ?? step;
  return { step, label };
}

/** `ms` on the frame grid of `frameMs`. */
export function onFrame(ms: number, frameMs: number): number {
  return Math.round(ms / frameMs) * frameMs;
}
