/**
 * Stable's ScoreV1 scoring, accuracy and grades.
 *
 * The difficulty multiplier and its drain time follow osu!lazer's
 * `LegacyRulesetExtensions.CalculateDifficultyPeppyStars` and
 * `OsuLegacyScoreSimulator` (Copyright (c) ppy Pty Ltd, MIT Licence).
 */

import { hasMod } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import type { BaseResult, HitCounts } from '../results.ts';
import type { Grade } from '../types.ts';

/** Points of a slider head, repeat or tail. */
export const SLIDER_EDGE_SCORE = 30;
/** Points of a slider tick. */
export const SLIDER_TICK_SCORE = 10;

/**
 * ScoreV1 multiplier of each mod; the multiplier of a combination is the
 * product (DT and NC count once together, as do HT and DC). Mods not listed
 * count as 1. Values as in lazer's `OsuLegacyScoreSimulator.GetLegacyScoreMultiplier`.
 */
const MOD_SCORE_MULTIPLIERS: readonly (readonly [readonly string[], number])[] = [
  [['NF'], 0.5],
  [['EZ'], 0.5],
  [['HT', 'DC'], 0.3],
  [['HD'], 1.06],
  [['HR'], 1.06],
  [['DT', 'NC'], 1.12],
  [['FL'], 1.12],
  [['SO'], 0.9],
  [['RX', 'AP'], 0],
];

/**
 * Where ScoreV2 (the SV2 mod) differs from `MOD_SCORE_MULTIPLIERS`, as
 * lazer's `OsuLegacyScoreSimulator.GetLegacyScoreMultiplier` gives it.
 */
const SCORE_V2_MULTIPLIERS: ReadonlyMap<string, number> = new Map([
  ['NF', 1],
  ['HR', 1.1],
  ['DT', 1.2],
]);

/**
 * Product of the score multipliers of the given mods (duplicates count
 * once): ScoreV1's, or ScoreV2's with SV2 among them.
 */
export function modScoreMultiplier(mods: readonly AppliedMod[]): number {
  const scoreV2 = hasMod(mods, 'SV2');
  let multiplier = 1;
  for (const [acronyms, value] of MOD_SCORE_MULTIPLIERS) {
    if (!acronyms.some((acronym) => hasMod(mods, acronym))) continue;
    multiplier *= (scoreV2 ? SCORE_V2_MULTIPLIERS.get(acronyms[0]!) : undefined) ?? value;
  }
  return multiplier;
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
  result: BaseResult,
  comboBefore: number,
  difficultyMultiplier: number,
  modMultiplier: number,
): number {
  if (result === 0) return 0;
  const comboPart =
    Math.max(comboBefore - 1, 0) * ((result / 25) * difficultyMultiplier * modMultiplier);
  return result + Math.trunc(comboPart);
}

/**
 * Accuracy from 0 to 1: 300s, 100s and 50s weighted 1, 1/3 and 1/6 over all
 * judged objects. Without any judgement it is 1, as osu!lazer's
 * `ScoreProcessor` defines it (and as both clients show it before the first
 * judgement).
 */
export function accuracy(counts: Readonly<HitCounts>): number {
  const total = counts.count300 + counts.count100 + counts.count50 + counts.countMiss;
  if (total === 0) return 1;
  return (300 * counts.count300 + 100 * counts.count100 + 50 * counts.count50) / (300 * total);
}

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
