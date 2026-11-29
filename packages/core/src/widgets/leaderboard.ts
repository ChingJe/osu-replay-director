/**
 * The live leaderboard: the website's scores of the difficulty with the play being shown placed
 * among them by its value so far.
 */

import type { OsuScore } from '../api-osu.ts';
import type { ReplayRank } from '../api-library.ts';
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
    mods: score.mods.map((mod) => mod.acronym),
    grade: score.rank,
    live: false,
  };
}

/** The website's rows sorted for one order and client; see `sortedWebsiteRows`. */
interface SortedRows {
  readonly scores: readonly OsuScore[];
  readonly limits: LeaderboardSource['limits'];
  readonly order: LeaderboardSource['order'];
  readonly stablePlay: boolean;
  /** Best first, ranks not set. */
  readonly rows: readonly LeaderboardRow[];
  /** The place of a value is known only above this one; minus infinity when it always is. */
  readonly floor: number;
}

const sortedCache = new WeakMap<LeaderboardSource, SortedRows>();

/**
 * The website's rows in the order's value, best first (equal values keep the website's order).
 * They are fixed for a playback while `widgetFrameAt` asks for them every frame, so they are
 * built and sorted once per leaderboard, order and client.
 */
function sortedWebsiteRows(source: LeaderboardSource, stablePlay: boolean): SortedRows {
  const cached = sortedCache.get(source);
  if (
    cached !== undefined &&
    cached.scores === source.scores &&
    cached.order === source.order &&
    cached.limits === source.limits &&
    cached.stablePlay === stablePlay
  ) {
    return cached;
  }
  const rows = source.scores.flatMap((score) => {
    const value = scoreValue(score, source.order, stablePlay);
    return value === null ? [] : [websiteRow(score, value, stablePlay)];
  });
  // A stable sort: equal values stay in the website's order.
  rows.sort((a, b) => b.score - a.score);
  // A request that came back full may hold more scores below its last one, so the place of a
  // value is known only above the highest of those lasts (a tie with it is not: an unseen score
  // of the same value ranks above). This is exact only in the website's own order, the total
  // score of the play's client, where the last score is the lowest of the request. By pp, or
  // for a stable play reading stable's score, an unseen score can have a higher value than the
  // last one, so the line is a best effort. A last score with no value in the order (no pp, or
  // a lazer-only score under a stable play) says nothing about what lies below it: no place is
  // known then.
  let floor = Number.NEGATIVE_INFINITY;
  for (const last of source.limits ?? []) {
    const value = source.order === 'pp' ? last.pp : scoreValue(last, source.order, stablePlay);
    floor = value === null ? Number.POSITIVE_INFINITY : Math.max(floor, value);
    if (floor === Number.POSITIVE_INFINITY) break;
  }
  const sorted: SortedRows = {
    scores: source.scores,
    limits: source.limits,
    order: source.order,
    stablePlay,
    rows,
    floor,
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

/** Whether a value's place is known given the `floor` of its rows (a tie with it is not). */
function isKnown(value: number, floor: number): boolean {
  return value > floor;
}

/** Whether the place of `value` among the website's scores is known; see `LeaderboardSource.limits`. */
export function livePlaceKnown(
  source: LeaderboardSource,
  sources: Pick<WidgetSources, 'client'>,
  value: number,
): boolean {
  return isKnown(value, sortedWebsiteRows(source, sources.client === 'stable').floor);
}

/**
 * The rows of the leaderboard with the live row placed: the website's scores in the order's
 * value (best first; equal values keep the website's order), the live row above every score
 * lower than its own and below those equal or higher (a tie does not overtake). Ranks are
 * 1-based over all rows, except that the live row has none (and the scores below it keep the
 * website's) where its place is not known: below every score of a leaderboard that came back
 * full, more scores may rank above it (osu!lazer's gameplay leaderboard shows no place then
 * either). The live row has `grade` (the play's, as the widget frame has it); its
 * misses are not known here and read 0. Every row returned is new; the website rows' `mods`
 * arrays are shared between frames.
 */
export function liveLeaderboard(
  source: LeaderboardSource,
  sources: WidgetSources,
  live: LiveValues,
  pp: number | null,
  grade: ReplayRank,
): { rows: LeaderboardRow[]; liveRank: number | null } {
  const { rows: website, floor } = sortedWebsiteRows(source, sources.client === 'stable');
  const value = source.order === 'pp' ? (pp ?? 0) : live.score;
  const index = placeOf(website, value);
  const known = isKnown(value, floor);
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
    misses: 0,
    mods: sources.mods.map((mod) => mod.acronym),
    grade,
    live: true,
  });
  for (let i = index; i < website.length; i++)
    rows.push({ ...website[i]!, rank: known ? i + 2 : i + 1 });
  return { rows, liveRank: known ? index + 1 : null };
}
