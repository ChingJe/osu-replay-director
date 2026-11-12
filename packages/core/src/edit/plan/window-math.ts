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

/** How far `x` is through `length`, 0–1 (1 when there is no length). */
export function fraction(x: number, length: number): number {
  return length > 0 ? clampMaxWins(x / length, 0, 1) : 1;
}
