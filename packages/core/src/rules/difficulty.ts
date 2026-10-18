/**
 * Conversions from beatmap difficulty settings to gameplay quantities.
 *
 * All times are beatmap time in milliseconds and all distances are osu! pixels.
 * Nothing here depends on mods: DT only makes beatmap time advance faster.
 *
 * The formulas follow osu!lazer's `IBeatmapDifficultyInfo.DifficultyRange`,
 * `OsuHitObject` (radius, preempt, fade-in, stack offset) and `OsuHitWindows`
 * (Copyright (c) ppy Pty Ltd, MIT Licence).
 */

/** Radius of a hit circle at CS 0 scale 1 (the size the skin textures are drawn for). */
export const OBJECT_RADIUS = 64;

/** Radius of a hit object in osu! pixels. */
export function circleRadius(circleSize: number): number {
  return 54.4 - 4.48 * circleSize;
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

/** Duration of an object's fade-in, starting at `time - preempt`. */
export function approachFadeIn(preempt: number): number {
  return 400 * Math.min(1, preempt / 450);
}

/**
 * One-sided hit windows. A hit with timing error `e` earns a result when
 * `|e| < window`.
 */
export interface HitWindows {
  hit300: number;
  hit100: number;
  hit50: number;
}

export function hitWindows(overallDifficulty: number): HitWindows {
  return {
    hit300: 80 - 6 * overallDifficulty,
    hit100: 140 - 8 * overallDifficulty,
    hit50: 200 - 10 * overallDifficulty,
  };
}

/** Offset (same for x and y) applied to an object per level of stack height. */
export function stackOffsetPerLevel(radius: number): number {
  return -6.4 * (radius / OBJECT_RADIUS);
}
