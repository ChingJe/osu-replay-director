/**
 * The timeline's horizontal axis: video time to pixels at a zoom (px per ms), the ruler's ticks,
 * and the frame grid a time snaps to.
 */

/** Zoom limits, px per ms. */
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

  /** The zoom that fits `total` ms in `width` px. */
  static fit(total: number, width: number): number {
    return clampZoom(Math.max(1, width - 2 * AXIS_PAD) / Math.max(1000, total));
  }
}

export function clampZoom(pxPerMs: number): number {
  return Math.min(ZOOM.max, Math.max(ZOOM.min, pxPerMs));
}

/** Most ticks the ruler draws, however far it reaches. */
const MAX_TICKS = 1500;

/**
 * Where the ruler ticks are for a zoom over `span` ms: a minor tick every `step` ms, a label
 * every `label` ms (the step is coarser when the ticks would be too many).
 */
export function rulerSteps(pxPerMs: number, span: number): { step: number; label: number } {
  const step =
    STEPS.find((candidate) => candidate * pxPerMs >= 8 && span / candidate <= MAX_TICKS) ??
    STEPS.at(-1)!;
  const label = STEPS.find((candidate) => candidate >= step && candidate * pxPerMs >= 64) ?? step;
  return { step, label };
}

/** `ms` on the frame grid of `frameMs`. */
export function onFrame(ms: number, frameMs: number): number {
  return Math.round(ms / frameMs) * frameMs;
}
