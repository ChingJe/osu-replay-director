/**
 * When the live row of the leaderboard changes its place over a whole play: the moments a
 * leaderboard that is drawn row by row can be asked about to know how the rows move (see
 * `leaderboardPlaces` for what a change is).
 */

import { countsAt } from '../hud/hud-values.ts';
import type { PlayRecord } from '../hud/play-record.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import type { BoardQuery } from './board-query.ts';
import { leaderboardPlaces, valueAt } from './leaderboard-places.ts';
import type { LiveValues, WidgetSources } from './widget-data.ts';

/** A time at which the live row has a new place, and what the play had then. */
export interface LeaderboardMoment {
  /** Beatmap ms; the first moment (the place before anything is judged) is at minus infinity. */
  readonly time: number;
  readonly live: LiveValues;
}

/**
 * The moments the live row of the leaderboard `query` names takes a new place, in time order, the first
 * being the place before anything is judged; none without a leaderboard. At most
 * `STYLE_PACK_LIMITS.historyStates` of them. `live` holds what the
 * record has of the play then (the score, accuracy, combo, misses and health); the grade is not in the
 * record and reads `A`, so that a row made from it is right in its place and name but not in its
 * grade.
 */
export function leaderboardMoments(
  sources: WidgetSources,
  record: PlayRecord,
  query: Readonly<BoardQuery>,
): LeaderboardMoment[] {
  // A bound on the work however the pp moves: the changes after it are not recorded.
  const places = leaderboardPlaces(sources, record, query).slice(
    0,
    STYLE_PACK_LIMITS.historyStates,
  );
  let highest = 0;
  let combos = 0;
  return places.map(({ time }) => {
    // The highest combo so far: the combo track up to this time.
    while (combos < record.combos.length && record.combos[combos]!.time <= time) {
      highest = Math.max(highest, record.combos[combos]!.value);
      combos++;
    }
    return {
      time,
      live: {
        score: valueAt(record.scores, time, 0),
        accuracy: valueAt(record.accuracy, time, record.initialAccuracy),
        combo: valueAt(record.combos, time, 0),
        maxCombo: highest,
        misses: countsAt(record, time).countMiss,
        health: valueAt(record.health, time, record.initialHealth),
        grade: 'A',
      },
    };
  });
}
