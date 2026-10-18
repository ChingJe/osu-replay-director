/**
 * ScoreV1 scoring, accuracy and grades, and the judgement rules that are
 * plain arithmetic (results from timing errors, slider results).
 *
 * The difficulty multiplier and its drain time follow osu!lazer's
 * `LegacyRulesetExtensions.CalculateDifficultyPeppyStars` and
 * `OsuLegacyScoreSimulator` (Copyright (c) ppy Pty Ltd, MIT Licence).
 */

import type { HitWindows } from './difficulty.ts';
import type { Mod } from './mods.ts';

/** Result of a circle, a whole slider or a spinner. 0 is a miss. */
export type HitResult = 300 | 100 | 50 | 0;

/**
 * A click this long (or longer) before an object's time is ignored and only
 * shakes the object; a closer one that is still outside the 50 window is a miss.
 */
export const EARLY_MISS_WINDOW = 400;

/** Points of a slider head, repeat or tail. */
export const SLIDER_EDGE_SCORE = 30;
/** Points of a slider tick. */
export const SLIDER_TICK_SCORE = 10;

/**
 * Result of a click with timing error `error` (click time minus object time),
 * or null when it lies outside the 50 window.
 */
export function resultForTimingError(
  error: number,
  windows: Readonly<HitWindows>,
): HitResult | null {
  const distance = Math.abs(error);
  if (distance < windows.hit300) return 300;
  if (distance < windows.hit100) return 100;
  if (distance < windows.hit50) return 50;
  return null;
}

/** Result of a finished slider from the number of scoring points hit. */
export function sliderResult(hitCount: number, totalCount: number): HitResult {
  if (hitCount >= totalCount) return 300;
  if (hitCount === 0) return 0;
  return hitCount * 2 >= totalCount ? 100 : 50;
}

export interface DifficultyMultiplierInput {
  hpDrainRate: number;
  circleSize: number;
  overallDifficulty: number;
  objectCount: number;
  /** Play time in whole seconds, breaks excluded; see `scoringDrainSeconds`. */
  drainSeconds: number;
}

/** Rounds to the nearest integer, halves to the even one, like C#'s `Math.Round`. */
export function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction < 0.5) return floor;
  if (fraction > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/**
 * ScoreV1 difficulty multiplier:
 * `round((HP + CS + OD + clamp(objects / seconds * 8, 0, 16)) / 38 * 5)`.
 *
 * Mirrors lazer's `LegacyRulesetExtensions.CalculateDifficultyPeppyStars`:
 * the settings are taken in single precision, zero play time gives the
 * maximum density, and halves round to the even integer. (lazer evaluates the
 * expression in `decimal` to imitate stable's 80-bit arithmetic; doubles are
 * used here, which can only differ on a value within rounding error of .5.)
 */
export function difficultyMultiplier(input: DifficultyMultiplierInput): number {
  const density =
    input.drainSeconds !== 0
      ? Math.min(16, Math.max(0, (input.objectCount / input.drainSeconds) * 8))
      : 16;
  const settings =
    Math.fround(input.hpDrainRate) +
    Math.fround(input.overallDifficulty) +
    Math.fround(input.circleSize);
  return roundHalfToEven(((settings + density) / 38) * 5);
}

/**
 * Play time used by the difficulty multiplier, as stable and lazer's legacy
 * score simulator compute it: last object start minus first object start
 * minus the breaks, every time rounded to a whole millisecond, and the result
 * truncated to whole seconds. 0 for a beatmap without objects.
 */
export function scoringDrainSeconds(
  hitObjects: readonly Readonly<{ time: number }>[],
  breaks: readonly Readonly<{ startTime: number; endTime: number }>[],
): number {
  const first = hitObjects[0];
  const last = hitObjects[hitObjects.length - 1];
  if (!first || !last) return 0;
  let breakTime = 0;
  for (const period of breaks) {
    breakTime += roundHalfToEven(period.endTime) - roundHalfToEven(period.startTime);
  }
  const length = roundHalfToEven(last.time) - roundHalfToEven(first.time) - breakTime;
  return Math.trunc(length / 1000);
}

/**
 * Points of a 300, 100 or 50 on a circle, a whole slider or a spinner:
 * `value + value * max(combo - 1, 0) * difficulty * mods / 25`, where
 * `comboBefore` is the combo before this hit. The combo part is truncated to
 * an integer, as stable does.
 */
export function hitScore(
  result: HitResult,
  comboBefore: number,
  difficultyMultiplier: number,
  modMultiplier: number,
): number {
  if (result === 0) return 0;
  const comboPart =
    Math.max(comboBefore - 1, 0) * ((result / 25) * difficultyMultiplier * modMultiplier);
  return result + Math.trunc(comboPart);
}

export interface HitCounts {
  count300: number;
  count100: number;
  count50: number;
  countMiss: number;
}

/** Accuracy from 0 to 1. Before the first judgement it is 1. */
export function accuracy(counts: Readonly<HitCounts>): number {
  const total = counts.count300 + counts.count100 + counts.count50 + counts.countMiss;
  if (total === 0) return 1;
  return (300 * counts.count300 + 100 * counts.count100 + 50 * counts.count50) / (300 * total);
}

/** `SSH` and `SH` are the silver SS and S shown when Hidden is on. */
export type Grade = 'SSH' | 'SS' | 'SH' | 'S' | 'A' | 'B' | 'C' | 'D';

/**
 * Grade of a set of results. `hidden` turns SS and S into their silver
 * versions. Without any judgement the grade is SS, matching the accuracy of 1.
 */
export function computeGrade(counts: Readonly<HitCounts>, hidden = false): Grade {
  const { count300, count50, countMiss } = counts;
  const total = count300 + counts.count100 + count50 + countMiss;
  // Ratios are compared in integers so that boundaries are exact.
  const over = (tenths: number): boolean => count300 * 10 > total * tenths;
  const noMiss = countMiss === 0;

  if (count300 === total) return hidden ? 'SSH' : 'SS';
  if (over(9) && count50 * 100 <= total && noMiss) return hidden ? 'SH' : 'S';
  if ((over(8) && noMiss) || over(9)) return 'A';
  if ((over(7) && noMiss) || over(8)) return 'B';
  if (over(6)) return 'C';
  return 'D';
}

/** Whether the grade is one of the silver ones. */
export function isSilverGrade(grade: Grade): boolean {
  return grade === 'SSH' || grade === 'SH';
}

/** Convenience for callers holding a mod list. */
export function gradeForMods(counts: Readonly<HitCounts>, mods: readonly Mod[]): Grade {
  return computeGrade(counts, mods.includes('HD'));
}
