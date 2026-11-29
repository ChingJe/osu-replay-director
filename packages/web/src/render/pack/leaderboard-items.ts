/** The rows of a leaderboard as the items of `leaderboard.rows`. */

import {
  colourOfHex,
  formatAccuracy,
  gradeColour,
  gradeLetter,
  STYLE_PACK_LIMITS,
} from '@ord/core';
import type {
  Item,
  LeaderboardRow,
  ReplayRank,
  RulesClient,
  Value,
  WidgetSources,
} from '@ord/core';
import { avatarOf } from '../media/pictures.ts';

export function avatarRef(sources: Readonly<WidgetSources> | null, userId: number | null): Value {
  const sha256 = avatarOf(sources, userId);
  return sha256 === null ? null : { kind: 'image', source: 'avatar', id: sha256 };
}

/** A grade's colour as the HUD draws it (`gradeColour` of the core). */
export function gradeColourOf(grade: ReplayRank): Value {
  return colourOfHex(`#${gradeColour(grade).toString(16).padStart(6, '0')}`);
}

/** The rows of a leaderboard as the items of `leaderboard.rows`, at most `leaderboardRows` of them. */
export function leaderboardRowItems(
  rows: readonly LeaderboardRow[],
  sources: Readonly<WidgetSources> | null,
  client: RulesClient,
): Item[] {
  return rows.slice(0, STYLE_PACK_LIMITS.leaderboardRows).map((row): Item => ({
    rank: row.rank,
    'rank.text': row.rank === null ? '—' : String(row.rank),
    name: row.username,
    avatar: avatarRef(sources, row.userId),
    pp: row.pp,
    score: row.score,
    'score.total': row.total,
    accuracy: row.accuracy,
    'combo.max': row.maxCombo,
    'count.miss': row.misses,
    mods: row.mods.filter((mod) => mod !== 'CL').join(''),
    grade: gradeLetter(row.grade),
    'grade.colour': gradeColourOf(row.grade),
    'accuracy.text': formatAccuracy(row.accuracy, client),
    live: row.live,
  }));
}
