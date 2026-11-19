/**
 * Several leaderboards of one difficulty (one per request of a mods filter) as one: a player
 * once, by their better score, ranked in the leaderboard's order.
 */

import type { OsuScore } from '../api-osu.ts';
import { LEADERBOARD_SIZE } from '../api-osu.ts';
import type { RulesClient } from '../types.ts';
import { scoreValue } from './leaderboard.ts';
import type { LeaderboardOrder } from './widget-data.ts';

/** The merged leaderboard and the order it is ranked in. */
export interface MergedLeaderboard {
  /** Best first, at most {@link LEADERBOARD_SIZE}. */
  scores: OsuScore[];
  /**
   * The order the scores are ranked in: `order`, or `pp` when a score by total score was asked
   * for and some score has no total.
   */
  order: LeaderboardOrder;
}

/**
 * Ranking by score needs every score's total: without them the scores are ranked by pp
 * instead.
 */
export function rankingOrder(
  scores: readonly OsuScore[],
  order: LeaderboardOrder,
): LeaderboardOrder {
  return order === 'score' && !scores.every((score) => Number.isFinite(score.totalScore))
    ? 'pp'
    : order;
}

/**
 * The scores of `boards` (each best first) as one leaderboard ranked by `order` for a play of
 * `client`: a stable play is ranked by stable's score (a score without one, set only in lazer,
 * is left out), a lazer play by the total score. Each player keeps their best score (the one
 * met first when equal), then the first {@link LEADERBOARD_SIZE} are kept; equal values keep the
 * order the boards list them in.
 */
export function mergeLeaderboards(
  boards: readonly (readonly OsuScore[])[],
  order: LeaderboardOrder,
  client: RulesClient,
): MergedLeaderboard {
  const all = boards.flat();
  const ranked = rankingOrder(all, order);
  const stablePlay = client === 'stable';
  const best = new Map<number, { score: OsuScore; value: number }>();
  for (const score of all) {
    const value = scoreValue(score, ranked, stablePlay);
    if (value === null) continue;
    const kept = best.get(score.user.userId);
    if (kept === undefined || value > kept.value) best.set(score.user.userId, { score, value });
  }
  // `Map` keeps the order players were first met in and `sort` is stable: ties stay in it.
  const scores = [...best.values()]
    .sort((a, b) => b.value - a.value)
    .slice(0, LEADERBOARD_SIZE)
    .map((entry) => entry.score);
  return { scores, order: ranked };
}
