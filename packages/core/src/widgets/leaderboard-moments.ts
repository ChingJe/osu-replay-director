/**
 * When the live row of the leaderboard changes its place over a whole play: the moments a
 * leaderboard that is drawn row by row can be asked about to know how the rows move. The place
 * follows the play's value in the leaderboard's order (its pp, or its score), which changes at
 * the pp points of the calculation and at the judgements that gain score, and stops where the
 * play is marked failed; so looking at those times alone finds every change.
 */

import type { PlayRecord } from '../hud/play-record.ts';
import type { ValueEntry } from '../hud/value-record.ts';
import { STYLE_PACK_LIMITS } from '../style-packs/limits.ts';
import { livePlace, livePlaceKnown } from './leaderboard.ts';
import { lastAtOrBefore } from './timed.ts';
import { ppAt } from './widget-data.ts';
import type { LiveValues, WidgetSources } from './widget-data.ts';

/** A time at which the live row has a new place, and what the play had then. */
export interface LeaderboardMoment {
  /** Beatmap ms; the first moment (the place before anything is judged) is at minus infinity. */
  readonly time: number;
  readonly live: LiveValues;
}

/** The value of the track `entries` at `time`: that of the last entry at or before it. */
function valueAt(entries: readonly ValueEntry[], time: number, initial: number): number {
  return lastAtOrBefore(entries, time)?.value ?? initial;
}

/**
 * The moments the live row of `sources`' leaderboard takes a new place, in time order, the first
 * being the place before anything is judged; none without a leaderboard. At most
 * `STYLE_PACK_LIMITS.historyStates` of them. `live` holds what the
 * record has of the play then (the score, accuracy, combo and health); the grade is not in the
 * record and reads `A`, so that a row made from it is right in its place and name but not in its
 * grade.
 */
export function leaderboardMoments(
  sources: WidgetSources,
  record: PlayRecord,
): LeaderboardMoment[] {
  const board = sources.leaderboard;
  if (board === null) return [];
  const times = new Set<number>([Number.NEGATIVE_INFINITY]);
  if (board.order === 'pp') {
    for (const point of sources.performance?.points ?? []) times.add(point.time);
  } else {
    for (const entry of record.scores) times.add(entry.time);
  }
  if (sources.markedFailTime !== null) times.add(sources.markedFailTime);
  const moments: LeaderboardMoment[] = [];
  let place = -1;
  let known = true;
  let highest = 0;
  let combos = 0;
  for (const time of [...times].sort((a, b) => a - b)) {
    const score = valueAt(record.scores, time, 0);
    const value = board.order === 'pp' ? (ppAt(sources, time) ?? 0) : score;
    const here = livePlace(board, sources, value);
    const placeKnown = livePlaceKnown(board, sources, value);
    // A row's rank shows only where its place is known, so crossing that line is a change too.
    if (here === place && placeKnown === known) continue;
    // A bound on the work however the pp moves: the changes after it are not recorded.
    if (moments.length >= STYLE_PACK_LIMITS.historyStates) break;
    place = here;
    known = placeKnown;
    // The highest combo so far: the combo track up to this time.
    while (combos < record.combos.length && record.combos[combos]!.time <= time) {
      highest = Math.max(highest, record.combos[combos]!.value);
      combos++;
    }
    moments.push({
      time,
      live: {
        score,
        accuracy: valueAt(record.accuracy, time, record.initialAccuracy),
        combo: valueAt(record.combos, time, 0),
        maxCombo: highest,
        health: valueAt(record.health, time, record.initialHealth),
        grade: 'A',
      },
    });
  }
  return moments;
}
