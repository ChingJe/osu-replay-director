/**
 * Conversions from beatmap difficulty settings to gameplay quantities.
 *
 * All times are beatmap time in milliseconds and all distances are osu! pixels.
 * Mods that change the settings apply before these conversions (see
 * `processBeatmap`); the speed mods only make beatmap time advance faster.
 *
 * The formulas follow osu!lazer's `IBeatmapDifficultyInfo.DifficultyRange`
 * and `OsuHitObject` (radius, preempt, fade-in, stack offset) (Copyright (c)
 * ppy Pty Ltd, MIT Licence). Hit windows belong to the rule set.
 */

/** Radius of a hit circle at CS 0 scale 1 (the size the skin textures are drawn for). */
export const OBJECT_RADIUS = 64;

/**
 * The radius is scaled up by this factor (in single precision). Stable's
 * source explains it as an allowance for old replays: builds up to May 2013
 * rounded the playfield size down, and the factor keeps their replays
 * working; it is what replays are judged with.
 */
const BROKEN_GAMEFIELD_ROUNDING_ALLOWANCE = Math.fround(1.00041);

/**
 * `min` at difficulty 0, `mid` at 5 and `max` at 10, linear in between, as
 * lazer's `IBeatmapDifficultyInfo.DifficultyRange` writes it (the order of
 * operations decides how a value close to an integer is rounded).
 */
export function difficultyRange(difficulty: number, min: number, mid: number, max: number): number {
  if (difficulty > 5) return mid + (max - mid) * ((difficulty - 5) / 5);
  if (difficulty < 5) return mid + (mid - min) * ((difficulty - 5) / 5);
  return mid;
}

/**
 * Radius of a hit object in osu! pixels: `64 * (1 - 0.7 * (CS - 5) / 5) / 2`,
 * times `BROKEN_GAMEFIELD_ROUNDING_ALLOWANCE`, in single precision like
 * lazer's `CalculateScaleFromCircleSize(cs, applyFudge: true)`.
 */
export function circleRadius(circleSize: number): number {
  const unscaled = Math.fround(1 - Math.fround(0.7) * ((Math.fround(circleSize) - 5) / 5));
  const scale = Math.fround(Math.fround(unscaled / 2) * BROKEN_GAMEFIELD_ROUNDING_ALLOWANCE);
  return Math.fround(OBJECT_RADIUS * scale);
}

/**
 * Factor of osu!'s automatic cursor size: the cursor shrinks with the circles,
 * 1 at CS 4, 0.86 at CS 5, 0.3 at CS 9. `1 - 0.7 * (1 + CS - 5) / 5`, as in
 * lazer's `OsuCursor.GetScaleForCircleSize` (it is given the circle size the
 * mods leave).
 */
export function automaticCursorScale(circleSize: number): number {
  return 1 - (0.7 * (1 + circleSize - 5)) / 5;
}

const PREEMPT_AR0 = 1800;
const PREEMPT_AR5 = 1200;
const PREEMPT_AR10 = 450;

/**
 * Time before an object's start at which it begins to appear: 1800 ms at AR 0,
 * 1200 ms at AR 5 and 450 ms at AR 10, linear in between.
 *
 * Like stable (and lazer's `DifficultyRangeInt`), the approach rate is taken
 * in single precision and the result is truncated to whole milliseconds. The
 * expression mirrors lazer's so that the truncation falls the same way, e.g.
 * AR 9.6 gives 509, not 510.
 */
export function approachPreempt(approachRate: number): number {
  const ar = Math.fround(approachRate);
  if (ar > 5) return Math.trunc(PREEMPT_AR5 + (PREEMPT_AR10 - PREEMPT_AR5) * ((ar - 5) / 5));
  if (ar < 5) return Math.trunc(PREEMPT_AR5 + (PREEMPT_AR5 - PREEMPT_AR0) * ((ar - 5) / 5));
  return PREEMPT_AR5;
}

/** The approach rate whose preempt is `preempt` ms (1800 at 0, 1200 at 5, 450 at 10). */
export function approachRateOfPreempt(preempt: number): number {
  return preempt > 1200 ? (1800 - preempt) / 120 : 5 + (1200 - preempt) / 150;
}

/** The overall difficulty whose 300 window is `window` ms (80 at 0, 50 at 5, 20 at 10). */
export function overallDifficultyOfWindow(window: number): number {
  return (80 - window) / 6;
}

/** Duration of an object's fade-in, starting at `time - preempt`. */
export function approachFadeIn(preempt: number): number {
  return 400 * Math.min(1, preempt / 450);
}

/** Offset (same for x and y) applied to an object per level of stack height. */
export function stackOffsetPerLevel(radius: number): number {
  return -6.4 * (radius / OBJECT_RADIUS);
}
