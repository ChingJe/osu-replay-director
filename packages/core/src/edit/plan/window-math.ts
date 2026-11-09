/**
 * The small curves a transition's window and the HUD around it are made of, shared by the frame
 * plan's layers and the HUD blend so that the two never disagree.
 */

/** After a cut, the HUD's numbers run to their new values over this long (video ms). */
export const HUD_CARRY_AFTER_CUT_MS = 450;
/** A hidden HUD fades back in over this long after a transition, and out over at most this long in one (video ms). */
export const HUD_FADE_MS = 300;
/**
 * The ghost frames of a fast-forward are as far apart as the beatmap time that this many video ms
 * of it cover, and at most `MAX_GHOST_STEP_MS` beatmap ms.
 */
export const GHOST_STEP_VIDEO_MS = 9;
export const MAX_GHOST_STEP_MS = 180;
/** A time skip dims the picture in over the first and out over the last of this share of its window. */
export const TIME_JUMP_DIM_SHARE = 0.2;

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

/** Eases in and out (quadratic), 0–1 to 0–1. */
export function ease(u: number): number {
  return u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
}

/** A fade's black over a window `u` (0–1) through it: in over the first half, out over the second. */
export function fadeBlack(u: number): number {
  return ease(1 - Math.abs(2 * u - 1));
}

/** A time skip's dimming `u` through its window: in over the first fifth, out over the last. */
export function timeJumpDim(u: number): number {
  return clampMaxWins(Math.min(u / TIME_JUMP_DIM_SHARE, (1 - u) / TIME_JUMP_DIM_SHARE), 0, 1);
}
