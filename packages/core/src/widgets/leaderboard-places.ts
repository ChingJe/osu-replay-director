/**
 * Where the play's row stands among the website's scores over a whole play, as the times it
 * changes: the place (how many scores rank above it) and whether that place is known. The place
 * follows the play's value in the leaderboard's order (its pp, or its score), which changes at
 * the pp points of the calculation and at the judgements that gain score, and stops where the
 * play is marked failed; so looking at those times alone finds every change.
 */

import type { PlayRecord } from '../hud/play-record.ts';
import type { ValueEntry } from '../hud/value-record.ts';
import type { BoardQuery } from './board-query.ts';
import { livePlace, livePlaceKnown } from './leaderboard.ts';
import { rankOfPlace } from './leaderboard-rank.ts';
import { lastAtOrBefore } from './timed.ts';
import { ppAt } from './widget-data.ts';
import type { LeaderboardSource, WidgetSources } from './widget-data.ts';

/** A time at which the play's row takes a new place, or a place that is (not) known. */
export interface LeaderboardPlace {
  /** Beatmap ms; the first (the place before anything is judged) is at minus infinity. */
  readonly time: number;
  /** How many website scores rank above the play's row: its 0-based place. */
  readonly place: number;
  /** Whether the place is known: not below every row of a board that came back full. */
  readonly known: boolean;
}

/**
 * What `leaderboardPlaces` reads of the sources, kept here beside the code that reads it: the
 * same inputs give the same places, so a cache of the places is valid while they are
 * unchanged. A source the function starts to read must be added here; a test fails for an input
 * that does not make the places be made again.
 */
export interface PlaceInputs {
  readonly board: object;
  readonly scores: unknown;
  readonly limits: unknown;
  readonly local: unknown;
  readonly size: unknown;
  readonly knownFrom: unknown;
  readonly noBoard: unknown;
  readonly order: string;
  readonly performance: unknown;
  readonly failedAt: number | null;
  readonly client: string;
}

/**
 * The inputs of the places of the board `query` names in `sources`; null without a leaderboard
 * (there are no places).
 */
export function placeInputs(
  sources: Readonly<WidgetSources>,
  query: Readonly<BoardQuery>,
): PlaceInputs | null {
  const board = sources.boards(query);
  if (board === null) return null;
  return {
    board,
    scores: board.scores,
    limits: board.limits,
    local: board.local,
    size: board.size,
    knownFrom: board.knownFrom,
    noBoard: board.noBoard,
    order: board.order,
    performance: sources.performance,
    failedAt: sources.markedFailTime,
    client: sources.client,
  };
}

/** Whether two sets of inputs give the same places. */
export function samePlaceInputs(a: PlaceInputs, b: PlaceInputs): boolean {
  return (Object.keys(a) as (keyof PlaceInputs)[]).every((key) => a[key] === b[key]);
}

/** The value of the track `entries` at `time`: that of the last entry at or before it. */
export function valueAt(entries: readonly ValueEntry[], time: number, initial: number): number {
  return lastAtOrBefore(entries, time)?.value ?? initial;
}

/**
 * The play's value in the leaderboard's order at `time`: its pp (0 where none is known yet), or
 * its score from the record.
 */
function playValue(
  sources: WidgetSources,
  board: LeaderboardSource,
  record: PlayRecord,
  time: number,
): number {
  return board.order === 'pp' ? (ppAt(sources, time) ?? 0) : valueAt(record.scores, time, 0);
}

/**
 * The times the play's row of the leaderboard `query` names changes its place or whether that
 * place is known, in time order, the first being the place before anything is judged; none
 * without a leaderboard. Every change is listed, however many there are (at most the number of
 * pp points or score changes of the play).
 */
export function leaderboardPlaces(
  sources: WidgetSources,
  record: PlayRecord,
  query: Readonly<BoardQuery>,
): LeaderboardPlace[] {
  const board = sources.boards(query);
  if (board === null) return [];
  const times = new Set<number>([Number.NEGATIVE_INFINITY]);
  if (board.order === 'pp') {
    for (const point of sources.performance?.points ?? []) times.add(point.time);
  } else {
    for (const entry of record.scores) times.add(entry.time);
  }
  if (sources.markedFailTime !== null) times.add(sources.markedFailTime);
  const places: LeaderboardPlace[] = [];
  let place = -1;
  let known = true;
  for (const time of [...times].sort((a, b) => a - b)) {
    const value = playValue(sources, board, record, time);
    const here = livePlace(board, sources, value);
    const placeKnown = livePlaceKnown(board, sources, value);
    // A row's rank shows only where its place is known, so crossing that line is a change too.
    if (here === place && placeKnown === known) continue;
    place = here;
    known = placeKnown;
    places.push({ time, place: here, known: placeKnown });
  }
  return places;
}

/**
 * The place the play's row has on the leaderboard `query` names where the play ends (1 for the
 * first), wherever the playhead is; null without a leaderboard, and where the place is not known
 * (below every row of a board that came back full).
 */
export function playEndPlace(
  sources: WidgetSources,
  record: PlayRecord,
  query: Readonly<BoardQuery>,
): number | null {
  const board = sources.boards(query);
  if (board === null) return null;
  const value = playValue(sources, board, record, Number.POSITIVE_INFINITY);
  return rankOfPlace(livePlace(board, sources, value), livePlaceKnown(board, sources, value));
}
