/**
 * The grade and accuracy of a play from the score data an osu!lazer replay file carries
 * (`LazerScoreInfo`), as osu!lazer computes them: the accuracy follows
 * `ScoreProcessor.ComputeAccuracy` with the base scores of `ScoreProcessor.GetBaseScoreForResult`
 * and the results `HitResultExtensions.AffectsAccuracy` counts (ppy/osu, MIT licence,
 * Copyright (c) ppy Pty Ltd <contact@ppy.sh>).
 */

import type { LazerHitResult, LazerScoreInfo, LazerStatistics, ReplayRank } from '@ord/core';

const RANKS: ReadonlySet<string> = new Set<ReplayRank>([
  'XH',
  'X',
  'SH',
  'S',
  'A',
  'B',
  'C',
  'D',
  'F',
]);

/** True for one of osu!lazer's grades. */
export function isReplayRank(value: unknown): value is ReplayRank {
  return typeof value === 'string' && RANKS.has(value);
}

/**
 * The base score of each result that counts towards accuracy. Misses, bonuses (spinner
 * bonus ticks), the ignored results, `combo_break` and `legacy_combo_increase` do not count;
 * the misses among them add nothing to either sum, so leaving them out changes nothing.
 */
const ACCURACY_BASE_SCORES: Readonly<Partial<Record<LazerHitResult, number>>> = {
  meh: 50,
  ok: 100,
  good: 200,
  great: 300,
  perfect: 315,
  small_tick_hit: 10,
  large_tick_hit: 30,
  slider_tail_hit: 150,
};

function baseScoreSum(statistics: LazerStatistics): number {
  let sum = 0;
  for (const [result, score] of Object.entries(ACCURACY_BASE_SCORES)) {
    sum += (statistics[result as LazerHitResult] ?? 0) * score;
  }
  return sum;
}

/** The grade lazer stored with the score; undefined when it has none (or an unknown one). */
export function lazerRank(info: LazerScoreInfo): ReplayRank | undefined {
  return isReplayRank(info.rank) ? info.rank : undefined;
}

/**
 * lazer's accuracy (0–1): the base score of the results over that of the maximum results.
 * Undefined when the file stores no maximum statistics (older lazer versions), which the
 * accuracy cannot be computed without.
 */
export function lazerAccuracy(info: LazerScoreInfo): number | undefined {
  const maximum = baseScoreSum(info.maximumStatistics);
  if (maximum <= 0) return undefined;
  return baseScoreSum(info.statistics) / maximum;
}
