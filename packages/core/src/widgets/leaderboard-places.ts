/**
 * Where the play's row stands among the website's scores over a whole play, as the times it
 * changes: the place (how many scores rank above it) and whether that place is known. The place
 * follows the play's value in the leaderboard's order (its pp, or its score), which changes at
 * the pp points of the calculation and at the judgements that gain score, and stops where the
 * play is marked failed; so looking at those times alone finds every change.
 */

import type { PlayRecord } from '../hud/play-record.ts';
import type { ValueEntry } from '../hud/value-record.ts';
import { livePlace, livePlaceKnown } from './leaderboard.ts';
import { lastAtOrBefore } from './timed.ts';
import { ppAt } from './widget-data.ts';
import type { WidgetSources } from './widget-data.ts';

/** A time at which the play's row takes a new place, or a place that is (not) known. */
export interface LeaderboardPlace {
  /** Beatmap ms; the first (the place before anything is judged) is at minus infinity. */
  readonly time: number;
  /** How many website scores rank above the play's row: its 0-based place. */
  readonly place: number;
  /** Whether the place is known; see `LeaderboardSource.limits`. */
  readonly known: boolean;
}

/** The value of the track `entries` at `time`: that of the last entry at or before it. */
export function valueAt(entries: readonly ValueEntry[], time: number, initial: number): number {
  return lastAtOrBefore(entries, time)?.value ?? initial;
}

/**
 * The play's value in the leaderboard's order at `time`: its pp (0 where none is known yet), or
 * its score from the record.
 */
function playValue(sources: WidgetSources, record: PlayRecord, time: number): number {
  return sources.leaderboard?.order === 'pp'
    ? (ppAt(sources, time) ?? 0)
    : valueAt(record.scores, time, 0);
}

/**
 * The times the play's row of `sources`' leaderboard changes its place or whether that place is
 * known, in time order, the first being the place before anything is judged; none without a
 * leaderboard. Every change is listed, however many there are (at most the number of pp points
 * or score changes of the play).
 */
export function leaderboardPlaces(sources: WidgetSources, record: PlayRecord): LeaderboardPlace[] {
  const board = sources.leaderboard;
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
    const value = playValue(sources, record, time);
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
