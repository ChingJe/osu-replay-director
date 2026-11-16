/**
 * Easing curves and the progress helper the animations share.
 *
 * `easeOutElasticHalf` is osu!framework's `OutElasticHalf` easing (Copyright
 * (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function easeOutQuad(t: number): number {
  return t * (2 - t);
}

/** `OutQuint`: fast at first, then slowing to a stop. */
export function easeOutQuint(t: number): number {
  return 1 - (1 - t) ** 5;
}

export function easeInQuad(t: number): number {
  return t * t;
}

/** Overshooting ease used for slider ticks popping in (osu-framework's `OutElasticHalf`). */
export function easeOutElasticHalf(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return Math.pow(2, -10 * t) * Math.sin((0.5 * t - 0.075) * ((2 * Math.PI) / 0.3)) + 1;
}

/** Progress 0-1 of `time` through `[start, start + duration]`; a zero duration is a step. */
export function progress(time: number, start: number, duration: number): number {
  if (duration <= 0) return time >= start ? 1 : 0;
  return clamp01((time - start) / duration);
}
