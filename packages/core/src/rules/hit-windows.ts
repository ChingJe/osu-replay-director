/**
 * The hit windows of circles and slider heads, which stable and lazer share.
 *
 * The formulas follow osu!lazer's `OsuHitWindows` (Copyright (c) ppy Pty
 * Ltd, MIT Licence).
 */

import { difficultyRange } from '../beatmap/difficulty.ts';

/**
 * A click this far or farther from an object's time is too early to count
 * at all (lazer's `OsuHitWindows.MISS_WINDOW`); a closer one outside the 50
 * window is a miss.
 */
export const MISS_WINDOW = 400;

/** The one-sided 300, 100 and 50 windows, in milliseconds. */
export interface ResultWindows {
  readonly hit300: number;
  readonly hit100: number;
  readonly hit50: number;
}

/**
 * One hit window: `floor(DifficultyRange(OD, ...)) - 0.5`, with OD in single
 * precision. Both clients truncate the window to whole milliseconds; half a
 * millisecond less keeps the boundary clear of whole-millisecond timing
 * errors, so `<` and `<=` agree on them.
 */
function hitWindow(overallDifficulty: number, od0: number, od5: number, od10: number): number {
  return Math.floor(difficultyRange(Math.fround(overallDifficulty), od0, od5, od10)) - 0.5;
}

/**
 * The windows lazer used before its release of 2025-07-10, which made
 * them match stable's: `DifficultyRange(OD, ...)` as it is, not truncated.
 */
export function untruncatedResultWindows(overallDifficulty: number): ResultWindows {
  const od = Math.fround(overallDifficulty);
  return {
    hit300: difficultyRange(od, 80, 50, 20),
    hit100: difficultyRange(od, 140, 100, 60),
    hit50: difficultyRange(od, 200, 150, 100),
  };
}

/** The 300, 100 and 50 windows at the given OD. */
export function resultWindows(overallDifficulty: number): ResultWindows {
  return {
    hit300: hitWindow(overallDifficulty, 80, 50, 20),
    hit100: hitWindow(overallDifficulty, 140, 100, 60),
    hit50: hitWindow(overallDifficulty, 200, 150, 100),
  };
}
