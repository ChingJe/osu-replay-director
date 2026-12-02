/**
 * The live leaderboard: the website's scores of the difficulty with the play being shown placed
 * among them by its value so far.
 */

import { normalizeMods } from '../mods.ts';
import type { OsuScore } from '../api-osu.ts';
import type { ReplayRank } from '../api-library.ts';
import { DEFAULT_LEADERBOARD_SIZE } from './leaderboard-size.ts';
import type { LeaderboardSize } from './leaderboard-size.ts';
import type {
  LeaderboardOrder,
  LeaderboardRow,
  LeaderboardSource,
  LiveValues,
  WidgetSources,
} from './widget-data.ts';

/**
 * A website score's value in the leaderboard's order; null for a score the board leaves out.
 * By score a play is compared with scores of its own client: a stable play with stable's
 * (legacy) total, which a score set only in lazer lacks (stable's own leaderboard shows no such
 * score), and a lazer play with the standardised total.
 */
export function scoreValue(
  score: OsuScore,
  order: LeaderboardOrder,
  stablePlay: boolean,
): number | null {
  if (order === 'pp') return score.pp ?? 0;
  return stablePlay ? score.legacyTotalScore : score.totalScore;
}

function websiteRow(score: OsuScore, value: number, stablePlay: boolean): LeaderboardRow {
  return {
    rank: 0,
    username: score.user.username,
    userId: score.user.userId,
    pp: score.pp,
    score: value,
    total: stablePlay ? score.legacyTotalScore : score.totalScore,
    accuracy: score.accuracy,
    maxCombo: score.maxCombo,
    misses: score.statistics.miss,
    // In the game's order whatever order the score was stored in (a saved job keeps the website's).
    mods: normalizeMods(score.mods).map((mod) => mod.acronym),
    grade: score.rank,
    live: false,
  };
}

/** The board's rows sorted for one order, size and client; see `sortedWebsiteRows`. */
interface SortedRows {
  readonly scores: readonly OsuScore[];
  readonly limits: LeaderboardSource['limits'];
  readonly size: LeaderboardSize;
  readonly order: LeaderboardSource['order'];
  readonly stablePlay: boolean;
  /** Best first, ranks not set. */
  readonly rows: readonly LeaderboardRow[];
  /**
   * Whether the board came back full: more scores exist below the rows (a request that came back
   * full, or scores the size cut off). A play below every row then has no known place.
   */
  readonly full: boolean;
}

const sortedCache = new WeakMap<LeaderboardSource, SortedRows>();

/**
 * The board's rows in the order's value, best first (equal values keep the website's order): the
 * first `size` of the source's scores as they came, sorted. They are fixed for a playback while
 * `widgetFrameAt` asks for them every frame, so they are built and sorted once per leaderboard,
 * order, size and client.
 */
function sortedWebsiteRows(source: LeaderboardSource, stablePlay: boolean): SortedRows {
  const size = source.size ?? DEFAULT_LEADERBOARD_SIZE;
  const cached = sortedCache.get(source);
  if (
    cached !== undefined &&
    cached.scores === source.scores &&
    cached.order === source.order &&
    cached.limits === source.limits &&
    cached.size === size &&
    cached.stablePlay === stablePlay
  ) {
    return cached;
  }
  const rows = source.scores.slice(0, size).flatMap((score) => {
    const value = scoreValue(score, source.order, stablePlay);
    return value === null ? [] : [websiteRow(score, value, stablePlay)];
  });
  // A stable sort: equal values stay in the website's order.
  rows.sort((a, b) => b.score - a.score);
  const sorted: SortedRows = {
    scores: source.scores,
    limits: source.limits,
    size,
    order: source.order,
    stablePlay,
    rows,
    full: (source.limits?.length ?? 0) > 0 || source.scores.length > size,
  };
  sortedCache.set(source, sorted);
  return sorted;
}

/** How many of `rows` (best first) have a value equal to or higher than `value`. */
function placeOf(rows: readonly LeaderboardRow[], value: number): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (rows[middle]!.score >= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Where the live row goes among the website's scores when the play's value (its pp, or its
 * score, as the leaderboard's order says) is `value`: the number of scores that rank above it,
 * which is its 0-based place in the rows.
 */
export function livePlace(
  source: LeaderboardSource,
  sources: Pick<WidgetSources, 'client'>,
  value: number,
): number {
  return placeOf(sortedWebsiteRows(source, sources.client === 'stable').rows, value);
}

/**
 * Whether a play that has `place` rows above it has a known place: any place among the rows is,
 * and below every row of a board that came back full it is not (more scores may rank above it;
 * osu!lazer's gameplay leaderboard shows no place then either). A play that ties with the last
 * row is below it, as a tie does not overtake. The one exception is `knownFrom`: the board left a
 * score of the play itself off (see `LeaderboardSource.knownFrom`), and a value from there up
 * is above every score that was not listed.
 */
function isKnown(
  sorted: SortedRows,
  place: number,
  value: number,
  knownFrom: number | undefined,
): boolean {
  return (
    !sorted.full || place < sorted.rows.length || (knownFrom !== undefined && value >= knownFrom)
  );
}

/** Whether the place of `value` among the board's rows is known; see `LeaderboardSource.limits`. */
export function livePlaceKnown(
  source: LeaderboardSource,
  sources: Pick<WidgetSources, 'client'>,
  value: number,
): boolean {
  const sorted = sortedWebsiteRows(source, sources.client === 'stable');
  return isKnown(sorted, placeOf(sorted.rows, value), value, source.knownFrom);
}

/**
 * The rows of the leaderboard with the live row placed: the board's scores (the first `size` the
 * osu! API gave) in the order's value (best first; equal values keep the API's order), the live
 * row above every score lower than its own and below those equal or higher (a tie does not
 * overtake). Ranks are 1-based over all rows, except that the live row has none where its place
 * is not known: below every row of a board that came back full (see `isKnown`). The live row has
 * `grade` (the play's, as the widget frame has it) and its misses so far.
 * Every row returned is new; the website rows' `mods` arrays are shared between frames.
 */
export function liveLeaderboard(
  source: LeaderboardSource,
  sources: WidgetSources,
  live: LiveValues,
  pp: number | null,
  grade: ReplayRank,
): { rows: LeaderboardRow[]; liveRank: number | null } {
  const sorted = sortedWebsiteRows(source, sources.client === 'stable');
  const website = sorted.rows;
  const value = source.order === 'pp' ? (pp ?? 0) : live.score;
  const index = placeOf(website, value);
  const known = isKnown(sorted, index, value, source.knownFrom);
  const rows: LeaderboardRow[] = [];
  for (let i = 0; i < index; i++) rows.push({ ...website[i]!, rank: i + 1 });
  rows.push({
    rank: known ? index + 1 : null,
    username: sources.playerName,
    userId: sources.player?.userId ?? null,
    pp,
    score: value,
    total: live.score,
    accuracy: live.accuracy,
    maxCombo: live.maxCombo,
    misses: live.misses,
    mods: sources.mods.map((mod) => mod.acronym),
    grade,
    live: true,
  });
  for (let i = index; i < website.length; i++) rows.push({ ...website[i]!, rank: i + 2 });
  return { rows, liveRank: known ? index + 1 : null };
}
