/**
 * The export's clock. While a video is exported nothing follows the audio clock: frame `n`
 * shows video time `n × 1000 / fps` exactly, and inside a gameplay clip that is beatmap time
 * `from + (videoMs − clipStart) × clockRate`. Every frame (and every subframe of motion blur)
 * is therefore the same on every computer and in every run, whatever the speed of rendering.
 */

import type { MotionBlurSettings } from './job.ts';

/** Video time of frame `n` at `fps` frames per second, ms. */
export function frameTime(n: number, fps: number): number {
  return (n * 1000) / fps;
}

/**
 * Frames of a video `durationMs` long: every frame whose time is before the end (the last frame
 * may show less than a full interval).
 */
export function frameCount(durationMs: number, fps: number): number {
  if (!(durationMs > 0)) return 0;
  return Math.ceil((durationMs * fps) / 1000 - 1e-9);
}

/**
 * Presentation timestamp of frame `n` in microseconds, as encoders and containers take it:
 * rounded to the microsecond, so that frame times never drift (frame `n` is always within
 * half a microsecond of its exact time).
 */
export function frameTimestampUs(n: number, fps: number): number {
  return Math.round((n * 1_000_000) / fps);
}

/**
 * The video times blended into frame `n`: one time without motion blur; with it, `frames`
 * instants evenly spread over `shutter` of the frame interval and centred on the frame's own
 * time (the k-th of N at `frameTime + ((k + 0.5) / N − 0.5) × shutter × 1000 / fps`). The
 * subframes are averaged with equal weights.
 */
export function subframeTimes(n: number, fps: number, blur: MotionBlurSettings): number[] {
  const centre = frameTime(n, fps);
  if (!blur.enabled || blur.frames <= 1) return [centre];
  const span = (blur.shutter * 1000) / fps;
  const times: number[] = [];
  for (let k = 0; k < blur.frames; k++) {
    times.push(centre + ((k + 0.5) / blur.frames - 0.5) * span);
  }
  return times;
}

/** Beatmap time at video time `videoMs` of a gameplay clip that starts at `clipStart` (video ms) showing beatmap time `from`. */
export function gameplayTime(
  from: number,
  clipStart: number,
  videoMs: number,
  clockRate: number,
): number {
  return from + (videoMs - clipStart) * clockRate;
}
