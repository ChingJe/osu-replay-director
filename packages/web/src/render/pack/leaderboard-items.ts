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
  PlayerOverrides,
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

/** A picture the user chose for the player, in its frame; null when it is switched off. */
function ownPicture(picture: NonNullable<PlayerOverrides['avatar']>): Value {
  return picture.asset === null
    ? null
    : { kind: 'image', source: 'library', id: picture.asset.sha256, frame: picture.frame };
}

/** A grade's colour as the HUD draws it (`gradeColour` of the core). */
export function gradeColourOf(grade: ReplayRank): Value {
  return colourOfHex(`#${gradeColour(grade).toString(16).padStart(6, '0')}`);
}

/**
 * The rows of a leaderboard as the items of `leaderboard.rows`, at most `leaderboardRows` of
 * them. The play's own row (`live`) shows the name and the picture `player` gives, the leaderboard
 * clip's own values for the player; the other rows are the website's.
 */
export function leaderboardRowItems(
  rows: readonly LeaderboardRow[],
  sources: Readonly<WidgetSources> | null,
  client: RulesClient,
  player?: Readonly<PlayerOverrides>,
): Item[] {
  return rows.slice(0, STYLE_PACK_LIMITS.leaderboardRows).map((row): Item => ({
    rank: row.rank,
    'rank.text': row.rank === null ? '—' : String(row.rank),
    name: row.live ? (player?.name ?? row.username) : row.username,
    avatar:
      row.live && player?.avatar !== undefined
        ? ownPicture(player.avatar)
        : avatarRef(sources, row.userId),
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
