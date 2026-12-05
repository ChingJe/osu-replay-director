/**
 * The row the plus button of a leaderboard adds: one that starts with the values the play's own
 * row has where the play ends.
 */

import type { ReplayRank } from '../api-library.ts';
import { countsAt } from '../hud/hud-values.ts';
import type { PlayRecord } from '../hud/play-record.ts';
import { textOfMods } from '../scores/score-rows.ts';
import { BOARD_ROWS_LIMITS } from './board-rows.ts';
import type { AddedRow } from './board-rows.ts';
import { ppAt } from './widget-data.ts';
import type { WidgetSources } from './widget-data.ts';

/** The name a row added with the plus button starts with. */
const NEW_ROW_NAME = 'New player';

/**
 * A row for a leaderboard as the plus button adds it, named `id` inside the leaderboard: it
 * starts with the values the play's own row has where the play ends (the pp it stops at, the
 * score, accuracy, highest combo and misses of the whole play, its mods without Classic, and
 * `grade`, the grade the play ends on), wherever the playhead is. A row of the play's values
 * ranks right below the play at its end, so adding one does not move the play there; while the
 * play has not reached them yet the row stands above it.
 * @internal Only its tests call it so far.
 */
export function addedRowAtPlayEnd(
  id: string,
  sources: WidgetSources,
  record: PlayRecord,
  grade: ReplayRank,
): AddedRow {
  const { score, combo, misses } = BOARD_ROWS_LIMITS;
  const within = (value: number, limits: { min: number; max: number }): number =>
    Math.min(limits.max, Math.max(limits.min, Math.round(value)));
  return {
    id,
    name: NEW_ROW_NAME,
    score: within(record.scores.at(-1)?.value ?? 0, score),
    accuracy: record.accuracy.at(-1)?.value ?? record.initialAccuracy,
    combo: within(
      record.combos.reduce((highest, entry) => Math.max(highest, entry.value), 0),
      combo,
    ),
    mods: textOfMods(sources.mods.map((mod) => mod.acronym)),
    pp: ppAt(sources, Number.POSITIVE_INFINITY),
    grade,
    misses: within(countsAt(record, Number.POSITIVE_INFINITY).countMiss, misses),
  };
}
