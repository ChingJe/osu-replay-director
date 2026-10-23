/**
 * Grades and accuracy as the library, the scenes and file names show them: the grades of replay
 * files (osu!lazer's `ScoreRank` names), the letters they are shown with, a replay's judgement
 * counts and accuracy, and the accuracy written to two decimals.
 */

import type { ReplayInfo, ReplayRank } from './api-library.ts';
import type { HitCounts } from './rules/results.ts';
import { accuracy } from './rules/stable/scoring.ts';
import type { Grade } from './rules/types.ts';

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
 * A 0–1 accuracy as a percentage with two decimals, rounded down as osu!lazer shows it (99.999%
 * is `99.99`, never `100.00`), without the percent sign: `98.76`. Values outside 0–1 are
 * clamped.
 */
export function formatAccuracyFloor(value: number): string {
  const hundredths = Math.floor(Math.min(1, Math.max(0, value)) * 10_000 + FLOOR_SLACK);
  return (hundredths / 100).toFixed(2);
}
