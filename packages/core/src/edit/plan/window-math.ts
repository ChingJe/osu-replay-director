/**
 * The small curves the frame plan is made of.
 */

/**
 * `value` held between `min` and `max`. Unlike the `clamp` of `math.ts` it gives `max` when `min`
 * is above `max` (the clip's in point past the end of its scene, say): the upper bound wins.
 */
export function clampMaxWins(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Eases in and out (quadratic), 0–1 to 0–1. */
export function ease(u: number): number {
  return u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
}

/** A dip's black `u` (0–1) through a window over a cut: in over the first half, out over the second. */
export function fadeBlack(u: number): number {
  return ease(1 - Math.abs(2 * u - 1));
}

/** How far `x` is through `length`, 0–1 (1 when there is no length). */
export function fraction(x: number, length: number): number {
  return length > 0 ? clampMaxWins(x / length, 0, 1) : 1;
}
