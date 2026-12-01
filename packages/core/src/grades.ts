/**
 * Grades and accuracy as the library, the scenes and file names show them: the grades of replay
 * files (osu!lazer's `ScoreRank` names), the letters they are shown with, a replay's judgement
 * counts and accuracy, and the accuracy written to two decimals.
 */

import type { ReplayInfo, ReplayRank } from './api-library.ts';
import type { HitCounts } from './rules/results.ts';
import { accuracy } from './rules/stable/scoring.ts';
import type { Grade } from './rules/types.ts';
import type { RulesClient } from './types.ts';

/** Every grade, best first: XH and SH are the silver SS and S (with HD or FL); F is a failed play. */
export const REPLAY_RANKS: readonly ReplayRank[] = Object.freeze([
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

// Fails to compile when a grade is added to ReplayRank but not to REPLAY_RANKS.
type MissingRanks = Exclude<ReplayRank, (typeof REPLAY_RANKS)[number]>;
const allRanksListed: [MissingRanks] extends [never] ? true : false = true;
void allRanksListed;

/** True for one of the grades of {@link REPLAY_RANKS}. */
export function isReplayRank(value: unknown): value is ReplayRank {
  return (REPLAY_RANKS as readonly unknown[]).includes(value);
}

/** Core's grades (`Grade`) under the names replay files use. */
const RANK_OF_GRADE: Readonly<Record<Grade, ReplayRank>> = Object.freeze({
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
export function rankOfGrade(grade: Grade): ReplayRank {
  return RANK_OF_GRADE[grade];
}

/** The letter shown for a grade: SS for X and XH, S for SH (the silver ones keep their letter). */
export function gradeLetter(rank: ReplayRank): string {
  if (rank === 'X' || rank === 'XH') return 'SS';
  if (rank === 'SH') return 'S';
  return rank;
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

/**
 * A star rating as osu!lazer shows it: rounded down to two decimals (5.999 is 5.99, so a map of
 * 6.9999 stars never shows 7.00), never below 0. The colour of the rating is taken from this
 * number, so the text and the colour always agree.
 */
export function shownStars(stars: number): number {
  // The small allowance keeps a value like 4.35 (434.999... after scaling) at 4.35.
  return Math.floor(Math.max(0, stars) * 100 + 1e-7) / 100;
}

/**
 * A star rating as text with two decimals, rounded down (see {@link shownStars}). Every text that
 * shows a star rating is written by this, so that one map never shows two ratings.
 */
export function formatStars(stars: number): string {
  return shownStars(stars).toFixed(2);
}
