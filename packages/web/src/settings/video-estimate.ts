/**
 * The rough render time the Video export settings show next to motion blur: every blended frame
 * is drawn, so the time grows with the frame rate times the frames blended. Only an estimate
 * (the real speed depends on the computer, the skin and the encoder); the text says so.
 */

/** Assumed minutes of rendering per minute of 60 fps video without motion blur. */
const RENDER_MINUTES_PER_MINUTE_60FPS = 1.1;

/** The length of the example video the estimate is given for, minutes. */
export const EXAMPLE_VIDEO_MINUTES = 4;

export interface RenderEstimate {
  /** Frames drawn for each second of video. */
  readonly framesPerSecond: number;
  /** How many times longer rendering takes than without motion blur. */
  readonly factor: number;
  /** Minutes the example video takes without and with the blur. */
  readonly minutesWithout: number;
  readonly minutesWith: number;
}

/** The estimate for `fps` and `blendedFrames` frames blended (1 for no motion blur). */
export function renderEstimate(fps: number, blendedFrames: number): RenderEstimate {
  const base = EXAMPLE_VIDEO_MINUTES * (fps / 60) * RENDER_MINUTES_PER_MINUTE_60FPS;
  return {
    framesPerSecond: fps * blendedFrames,
    factor: blendedFrames,
    minutesWithout: Math.max(1, Math.round(base)),
    minutesWith: Math.max(1, Math.round(base * blendedFrames)),
  };
}
