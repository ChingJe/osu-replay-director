/**
 * Several leaderboards of one difficulty (one per request of a mods filter) as one: a player
 * once, by their better score, ranked in the leaderboard's order.
 */

import type { OsuScore } from '../api-osu.ts';
import { LEADERBOARD_SIZE } from '../api-osu.ts';
import type { RulesClient } from '../types.ts';
import { scoreValue } from './leaderboard.ts';
import type { LeaderboardOrder } from './widget-data.ts';

/** Which scores with SD or PF a merged leaderboard keeps. */
interface VariantSwitches {
  sd: boolean;
  pf: boolean;
}

/** The merged leaderboard and the order it is ranked in. */
export interface MergedLeaderboard {
  /** Best first, at most {@link LEADERBOARD_SIZE}. */
  scores: OsuScore[];
  /**
   * The order the scores are ranked in: `order`, or `pp` when a score by total score was asked
   * for and some score has no total, or `score` when pp was asked for and no score has any.
   */
  order: LeaderboardOrder;
  /**
   * The lowest score of every request that came back full (and of the merged list when it was cut
   * to {@link LEADERBOARD_SIZE}): more scores may exist below each. Empty when none did.
   */
  limits: OsuScore[];
}

/** Whether `score` has the total a play of `client` is ranked by (see `scoreValue`). */
function hasTotalFor(score: OsuScore, client: RulesClient): boolean {
  return Number.isFinite(client === 'stable' ? score.legacyTotalScore : score.totalScore);
}

/**
 * The order `scores` can be ranked in when `order` is asked for, for a play of `client`. Ranking
 * by score needs every score's total, and some score with the one the client ranks by (stable's
 * own score for a stable play, which a score set only in lazer lacks and is left out for): without
 * them the scores are ranked by pp, as a board by score would have no rows. Ranking by pp needs
 * the scores to have any (the website gives none for a map that is not ranked or approved: loved
 * and qualified maps) and the play's own pp to be known (`playHasPp`: the pp calculation may be
 * unavailable or fail): when either is missing and the scores can be ranked by score, they are.
 * Without scores there is nothing to decide by and `order` stays.
 */
export function rankingOrder(
  scores: readonly OsuScore[],
  order: LeaderboardOrder,
  client: RulesClient,
  playHasPp = true,
): LeaderboardOrder {
  if (scores.length === 0) return order;
  const totals =
    scores.every((score) => Number.isFinite(score.totalScore)) &&
    scores.some((score) => hasTotalFor(score, client));
  if (order === 'score') return totals ? 'score' : 'pp';
  const noPp = !playHasPp || scores.every((score) => score.pp === null || score.pp === undefined);
  return totals && noPp ? 'score' : 'pp';
}

function keptByVariants(score: OsuScore, keep: VariantSwitches): boolean {
  const has = (acronym: string): boolean => score.mods.some((mod) => mod.acronym === acronym);
  return (keep.sd || !has('SD')) && (keep.pf || !has('PF'));
}

/**
 * The lowest score of each of `boards` (each best first) that came back full, as the website
 * gives at most {@link LEADERBOARD_SIZE} of a leaderboard: more may exist below it.
 */
export function fullBoardLimits(boards: readonly (readonly OsuScore[])[]): OsuScore[] {
  return boards.flatMap((board) =>
    board.length >= LEADERBOARD_SIZE ? [board[board.length - 1]!] : [],
  );
}

/**
 * The scores of `boards` (each best first) as one leaderboard ranked by `order` for a play of
 * `client`: a stable play is ranked by stable's score (a score without one, set only in lazer,
 * is left out), a lazer play by the total score. The website cannot filter SD and PF away, so a
 * score with SD (or PF) is dropped here when `keep.sd` (or `keep.pf`) is off, before the best
 * score of each player is chosen: a player whose better score has SD falls back to their other
 * one. CL is never dropped. Each player keeps their best score by `order` (the one met first
 * when equal); the kept scores are listed by score, as the website lists them, and the first
 * {@link LEADERBOARD_SIZE} are kept; equal scores keep the order in which they are met in
 * `boards`.
 */
export function mergeLeaderboards(
  boards: readonly (readonly OsuScore[])[],
  order: LeaderboardOrder,
  client: RulesClient,
  keep: VariantSwitches,
): MergedLeaderboard {
  const all = boards.flat().filter((score) => keptByVariants(score, keep));
  const ranked = rankingOrder(all, order, client);
  const stablePlay = client === 'stable';
  const best = new Map<number, { score: OsuScore; value: number }>();
  for (const score of all) {
    const value = scoreValue(score, ranked, stablePlay);
    if (value === null) continue;
    const kept = best.get(score.user.userId);
    if (kept !== undefined && value <= kept.value) continue;
    // Setting a key again would keep the place of the replaced score; the new one takes its own.
    best.delete(score.user.userId);
    best.set(score.user.userId, { score, value });
  }
  // The merged list stands in for the website's own: listed by score, as the website lists a
  // leaderboard, so that a board of the first N scores (see `LeaderboardSource.size`) is the
  // first N by score whatever it is ranked by. `Map` keeps the order the kept scores were met in
  // and `sort` is stable: ties stay in it.
  // Scores without a total (the board then ranks by pp) are listed as they are ranked.
  const entries = [...best.values()];
  const totals = entries.map((entry) => scoreValue(entry.score, 'score', stablePlay));
  const listed = totals.every((total) => total !== null && Number.isFinite(total))
    ? entries.map((entry, index) => ({ ...entry, listed: totals[index]! }))
    : entries.map((entry) => ({ ...entry, listed: entry.value }));
  const sorted = listed.sort((a, b) => b.listed - a.listed);
  const scores = sorted.slice(0, LEADERBOARD_SIZE).map((entry) => entry.score);
  const limits = fullBoardLimits(boards);
  if (sorted.length > LEADERBOARD_SIZE) limits.push(scores[scores.length - 1]!);
  return { scores, order: ranked, limits };
}
