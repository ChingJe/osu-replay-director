/**
 * The live leaderboard: the website's scores of the difficulty with the play being shown placed
 * among them by its value so far.
 */

import type { ReplayGrade } from '../api-library.ts';
import { changedRate, changedRateAcronyms } from '../mods.ts';
import { placeAmongRows, tiedAddedRows } from '../scores/row-entries.ts';
import { isAddedRowId } from '../scores/score-rows.ts';
import { boardRowEntries, rankingValue, scoreValue } from './board-row-entries.ts';
import type { BoardRowEntry } from './board-row-entries.ts';
import { rankOfPlace } from './leaderboard-rank.ts';
import { DEFAULT_LEADERBOARD_SIZE } from './leaderboard-size.ts';
import type { LeaderboardSize } from './leaderboard-size.ts';
import type {
  LeaderboardRow,
  LeaderboardSource,
  LiveBoard,
  LiveValues,
  WidgetSources,
} from './widget-data.ts';

export { scoreValue };

/** The board's rows sorted for one order, size and client; see `sortedWebsiteRows`. */
interface SortedRows {
  readonly scores: LeaderboardSource['scores'];
  readonly limits: LeaderboardSource['limits'];
  readonly size: LeaderboardSize;
  readonly order: LeaderboardSource['order'];
  readonly stablePlay: boolean;
  readonly taken: LeaderboardSource['taken'];
  readonly changed: LeaderboardSource['rows'];
  readonly local: LeaderboardSource['local'];
  readonly players: LeaderboardSource['players'];
  /** Every row there is, listed or not, best first (see `boardRowEntries`). */
  readonly entries: readonly BoardRowEntry[];
  /** The rows the clip lists, best first, before the board is cut to its size. */
  readonly listed: readonly LeaderboardRow[];
  /** The rows the board lists, best first, ranks not set: the first `size` of `listed`. */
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
 * first `size` of the source's scores as they came, with what the clip typed for them and the rows
 * it added (`boardRowEntries`), sorted. They are fixed for a playback while `widgetFrameAt` asks
 * for them every frame, so they are built and sorted once per leaderboard, order, size and client.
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
    cached.stablePlay === stablePlay &&
    cached.taken === source.taken &&
    cached.changed === source.rows &&
    cached.local === source.local &&
    cached.players === source.players
  ) {
    return cached;
  }
  const entries = boardRowEntries(source, stablePlay);
  // The size cuts what the clip listed: more than `size` rows only where it added some.
  const listed = entries.filter((entry) => entry.shown).map((entry) => entry.row);
  const rows = listed.slice(0, size);
  const sorted: SortedRows = {
    scores: source.scores,
    limits: source.limits,
    size,
    order: source.order,
    stablePlay,
    taken: source.taken,
    changed: source.rows,
    local: source.local,
    players: source.players,
    entries,
    listed,
    rows,
    // The size cut some scores or replays off: more rows may rank above a play below the rows
    // listed.
    full:
      (source.limits?.length ?? 0) > 0 ||
      source.scores.length > size ||
      // Replays left out (a repeat of a website score, the other client, hidden) cut nothing off.
      (source.scores.length + (source.local?.length ?? 0) > size && listed.length > size),
  };
  sortedCache.set(source, sorted);
  return sorted;
}

/**
 * Every row of the board `source` names (the listed ones and those left off), best first, for the
 * inspector's list; see `boardRowEntries`.
 */
export function boardRows(
  source: LeaderboardSource,
  sources: Pick<WidgetSources, 'client'>,
): readonly BoardRowEntry[] {
  return sortedWebsiteRows(source, sources.client === 'stable').entries;
}

/** Whether the clip added the row. */
const isAdded = (row: LeaderboardRow): boolean => row.id !== undefined && isAddedRowId(row.id);

/**
 * How many of `rows` (best first) rank above a play of `value`: those with a higher value, and
 * of those with the same value the rows of a source (a tie does not overtake) but not the rows
 * the clip added, which the play stands above. A board by pp has rows without pp last: the play
 * is above them only by beating a row that has pp (see `placeAmongRows`).
 */
function placeOf(
  rows: readonly LeaderboardRow[],
  value: number,
  order: LeaderboardSource['order'],
): number {
  return placeAmongRows(rows, value, (row) => rankingValue(row, order), isAdded);
}

/**
 * Where the live row goes among the website's scores when the play's value (its pp, or its
 * score, as the leaderboard's order says) is `value`: the number of listed rows above it, those
 * the board's size cut off included, which is its 0-based place.
 */
export function livePlace(
  source: LeaderboardSource,
  sources: Pick<WidgetSources, 'client'>,
  value: number,
): number {
  return placeOf(
    sortedWebsiteRows(source, sources.client === 'stable').listed,
    value,
    source.order,
  );
}

/** Whether the play's row is the only one of a play the website has no board for. */
const standsAlone = (sorted: SortedRows, noBoard: LeaderboardSource['noBoard']): boolean =>
  noBoard === true && sorted.listed.length === 0;

/**
 * Whether a play that has `place` rows above it has a known place: any place among the rows is,
 * and below every row of a board that came back full it is not (more scores may rank above it;
 * osu!lazer's gameplay leaderboard shows no place then either). A play that ties with the last
 * row is below it, as a tie does not overtake. The one exception is `knownFrom`: the board left a
 * score of the play itself off (see `LeaderboardSource.knownFrom`), and a value from there up
 * is above every score that was not listed. The rows the clip added that tie with the play are
 * taken as not there. A row that {@link standsAlone} has nothing to be placed among.
 */
function isKnown(
  sorted: SortedRows,
  place: number,
  value: number,
  { knownFrom, noBoard }: Pick<LeaderboardSource, 'knownFrom' | 'noBoard'>,
): boolean {
  if (standsAlone(sorted, noBoard)) return false;
  if (!sorted.full || (knownFrom !== undefined && value >= knownFrom)) return true;
  // The rows the clip added that tie with the play lie right below it and say nothing of the
  // scores that are not listed: the place is known where it would be without them, so adding
  // such a row changes neither the play's place nor whether it has one.
  const tied = tiedAddedRows(
    sorted.listed,
    place,
    value,
    (row) => rankingValue(row, sorted.order),
    isAdded,
  );
  return place < Math.min(sorted.size, sorted.listed.length - tied);
}

/** Whether the place of `value` among the board's rows is known; see `LeaderboardSource.limits`. */
export function livePlaceKnown(
  source: LeaderboardSource,
  sources: Pick<WidgetSources, 'client'>,
  value: number,
): boolean {
  const sorted = sortedWebsiteRows(source, sources.client === 'stable');
  return isKnown(sorted, placeOf(sorted.listed, value, sorted.order), value, source);
}

/**
 * The rows of the leaderboard with the live row placed: the board's scores (the first `size` the
 * osu! API gave) in the order's value (best first; equal values keep the API's order), the live
 * row above every score lower than its own and below those equal or higher (a tie does not
 * overtake). Ranks are 1-based over all rows, except that the live row has none where its place
 * is not known: below every row of a board that came back full, or alone (see `isKnown`). The
 * live row has `grade` (the play's, as the widget frame has it) and its misses so far.
 * Every row returned is new; the website rows' `mods` arrays are shared between frames.
 */
export function liveLeaderboard(
  source: LeaderboardSource,
  sources: WidgetSources,
  live: LiveValues,
  pp: number | null,
  grade: ReplayGrade,
): LiveBoard {
  const sorted = sortedWebsiteRows(source, sources.client === 'stable');
  const website = sorted.rows;
  const value = source.order === 'pp' ? (pp ?? 0) : live.score;
  const place = placeOf(sorted.listed, value, sorted.order);
  const index = Math.min(place, website.length);
  const known = isKnown(sorted, place, value, source);
  const rows: LeaderboardRow[] = [];
  const rates = changedRateAcronyms(sources.mods);
  const rate = changedRate(sources.mods);
  for (let i = 0; i < index; i++) rows.push({ ...website[i]!, rank: i + 1 });
  rows.push({
    rank: rankOfPlace(place, known),
    username: sources.playerName,
    userId: sources.player?.userId ?? null,
    pp,
    score: value,
    total: live.score,
    accuracy: live.accuracy,
    maxCombo: live.maxCombo,
    misses: live.misses,
    mods: sources.mods.map((mod) => mod.acronym),
    ...(rates.length === 0 ? {} : { rateMods: rates }),
    ...(rate === null ? {} : { rate }),
    grade,
    live: true,
    ...(standsAlone(sorted, source.noBoard) ? { alone: true } : {}),
  });
  for (let i = index; i < website.length; i++) rows.push({ ...website[i]!, rank: i + 2 });
  return { rows, liveRank: rankOfPlace(place, known) };
}
