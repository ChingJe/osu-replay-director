/**
 * The live leaderboard: the website's scores of the difficulty with the play being shown placed
 * among them by its value so far.
 */

import type { OsuScore } from '../api-osu.ts';
import type {
  LeaderboardRow,
  LeaderboardSource,
  LiveValues,
  WidgetSources,
} from './widget-data.ts';

/** A website score's value in the leaderboard's order. */
function scoreValue(score: OsuScore, source: LeaderboardSource, stablePlay: boolean): number {
  if (source.order === 'pp') return score.pp ?? 0;
  // A stable play is compared with stable's scores; a lazer score has none, so its own is used.
  return stablePlay ? (score.legacyTotalScore ?? score.totalScore) : score.totalScore;
}

function websiteRow(score: OsuScore, value: number): LeaderboardRow {
  return {
    rank: 0,
    username: score.user.username,
    userId: score.user.userId,
    pp: score.pp,
    score: value,
    accuracy: score.accuracy,
    maxCombo: score.maxCombo,
    misses: score.statistics.miss,
    mods: score.mods.map((mod) => mod.acronym),
    live: false,
  };
}

/**
 * The rows of the leaderboard with the live row placed: the website's scores in the order's
 * value (best first; equal values keep the website's order), the live row above every score
 * lower than its own and below those equal or higher (a tie does not overtake). Ranks are
 * 1-based over all rows. The live row's misses are not known here and read 0.
 */
export function liveLeaderboard(
  source: LeaderboardSource,
  sources: WidgetSources,
  live: LiveValues,
  pp: number | null,
): { rows: LeaderboardRow[]; liveRank: number } {
  const stablePlay = sources.client === 'stable';
  const rows = source.scores.map((score) =>
    websiteRow(score, scoreValue(score, source, stablePlay)),
  );
  // A stable sort: equal values stay in the website's order.
  rows.sort((a, b) => b.score - a.score);
  const value = source.order === 'pp' ? (pp ?? 0) : live.score;
  let index = 0;
  while (index < rows.length && rows[index]!.score >= value) index++;
  rows.splice(index, 0, {
    rank: 0,
    username: sources.playerName,
    userId: sources.player?.userId ?? null,
    pp,
    score: value,
    accuracy: live.accuracy,
    maxCombo: live.maxCombo,
    misses: 0,
    mods: sources.mods.map((mod) => mod.acronym),
    live: true,
  });
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  return { rows, liveRank: index + 1 };
}
