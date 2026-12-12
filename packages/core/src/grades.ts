/**
 * Grades and accuracy as the library, the scenes and file names show them: the grades of replay
 * files (osu!lazer's `ScoreRank` names), the letters they are shown with, a replay's judgement
 * counts and accuracy, and the accuracy written to two decimals.
 */

import type { ReplayInfo, ReplayGrade } from './api-library.ts';
import type { HitCounts } from './rules/results.ts';
import { accuracy } from './rules/stable/scoring.ts';
import type { Grade } from './rules/types.ts';
import type { RulesClient } from './types.ts';

/** Every grade, best first: XH and SH are the silver SS and S (with HD or FL); F is a failed play. */
export const REPLAY_GRADES: readonly ReplayGrade[] = Object.freeze([
  'XH',
  'X',
  'SH',
  'S',
  'A',
  'B',
  'C',
  'D',
  'F',
] as const);

// Fails to compile when a grade is added to ReplayGrade but not to REPLAY_GRADES.
type MissingGrades = Exclude<ReplayGrade, (typeof REPLAY_GRADES)[number]>;
const allGradesListed: [MissingGrades] extends [never] ? true : false = true;
void allGradesListed;

/** True for one of the grades of {@link REPLAY_GRADES}. */
export function isReplayGrade(value: unknown): value is ReplayGrade {
  return (REPLAY_GRADES as readonly unknown[]).includes(value);
}

/** Core's grades (`Grade`) under the names replay files use. */
const REPLAY_GRADE_OF: Readonly<Record<Grade, ReplayGrade>> = Object.freeze({
  SSH: 'XH',
  SS: 'X',
  SH: 'SH',
  S: 'S',
  A: 'A',
  B: 'B',
  C: 'C',
  D: 'D',
  F: 'F',
});

/** The replay file name of a grade the rules computed. */
export function replayGradeOf(grade: Grade): ReplayGrade {
  return REPLAY_GRADE_OF[grade];
}

/** The letter shown for a grade: SS for X and XH, S for SH (the silver ones keep their letter). */
export function gradeLetter(grade: ReplayGrade): string {
  if (grade === 'X' || grade === 'XH') return 'SS';
  if (grade === 'SH') return 'S';
  return grade;
}

/** A replay's judgement counts (from its header) in the form the rules count them. */
export function replayHitCounts(info: Pick<ReplayInfo, 'counts'>): HitCounts {
  const { n300, n100, n50, miss } = info.counts;
  return { count300: n300, count100: n100, count50: n50, countMiss: miss };
}

/**
 * A replay's accuracy (0–1): its own when it has one (a lazer replay's, as lazer computed it),
 * else stable's from its judgement counts.
 */
export function replayAccuracy(info: Pick<ReplayInfo, 'counts' | 'accuracy'>): number {
  if (typeof info.accuracy === 'number' && Number.isFinite(info.accuracy)) return info.accuracy;
  return accuracy(replayHitCounts(info));
}

/**
 * Slack added before rounding down, in hundredths of a percent. `value * 10_000` carries
 * floating-point error of about 1e-12 (so 0.9876 may come out as 9875.999…), which this
 * absorbs; a true accuracy, a ratio of whole scores, is never that close below a hundredth
 * (it is at least one over the ratio's denominator away, millions of times more), so nothing
 * is rounded up. The same slack is used wherever an accuracy is shown.
 */
const FLOOR_SLACK = 1e-9;

/**
 * A 0–1 accuracy as a percentage with two decimals, without the percent sign (`98.76`), the way
 * the game of the play's `client` shows it. Values outside 0–1 are clamped.
 *
 * - osu!lazer rounds down, so that 99.999% never reads 100.00% beside a grade that needs the
 *   whole number: this follows `FormatUtils.FormatAccuracy` of osu!lazer
 *   (osu.Game/Utils/FormatUtils.cs, MIT licence, Copyright (c) ppy Pty Ltd), which floors the
 *   fraction to four decimal digits.
 * - osu! stable shows the value to the nearest hundredth (its results screen and its counter
 *   format the percentage as `0.00`), so 97.718% is `97.72`, and 99.996% is `100.00`. A tie
 *   (99.995%) goes up: the value is taken to 15 significant digits first, as .NET's custom
 *   number formats do, so floating-point error does not decide it.
 */
export function formatAccuracy(value: number, client: RulesClient): string {
  const clamped = Math.min(1, Math.max(0, value));
  if (client === 'stable') {
    const hundredths = Math.round(Number((clamped * 10_000).toPrecision(15)));
    return (hundredths / 100).toFixed(2);
  }
  const hundredths = Math.floor(clamped * 10_000 + FLOOR_SLACK);
  return (hundredths / 100).toFixed(2);
}
