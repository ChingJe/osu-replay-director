/** Frame selection for animated skin elements. */

/**
 * Duration of one frame in milliseconds.
 *
 * Stable's rule: a positive `AnimationFramerate` in `skin.ini` is the frame
 * rate; otherwise (the default, -1) the whole animation takes one second, so
 * the rate equals the number of frames.
 */
export function frameDuration(frameCount: number, iniFramerate: number): number {
  if (iniFramerate > 0) return 1000 / iniFramerate;
  return 1000 / Math.max(1, frameCount);
}

/**
 * Index of the frame shown `elapsed` ms after the animation started.
 * A looping animation wraps; a one-shot animation holds its last frame.
 * Before the start the first frame is shown.
 */
export function frameIndex(
  elapsed: number,
  frameCount: number,
  frameDurationMs: number,
  loop: boolean,
): number {
  if (frameCount <= 1 || !(elapsed > 0) || !(frameDurationMs > 0)) return 0;
  const frame = Math.floor(elapsed / frameDurationMs);
  return loop ? frame % frameCount : Math.min(frame, frameCount - 1);
}
