/** The rows of a leaderboard as the items of `leaderboard.rows`. */

import {
  ALONE,
  acronymsInWrittenOrder,
  colourOfHex,
  formatAccuracy,
  gradeColour,
  gradeLetter,
  isRowOfPlayer,
  modItem,
  withoutIconsFor,
  playerPictureValue,
  playerValues,
  STYLE_PACK_LIMITS,
  rankText,
} from '@ord/core';
import type {
  Item,
  LeaderboardRow,
  RowId,
  PlayerOverrides,
  PlayPlayer,
  PlayerPicture,
  ModIconLookup,
  ReplayGrade,
  RulesClient,
  Value,
  WidgetSources,
} from '@ord/core';
import { avatarOf } from '../media/pictures.ts';

/**
 * Names the row an item of `leaderboard.rows` was made from. A symbol, so that no expression of a
 * style can read it and a copy of the item (a follow's window copies its rows) keeps it.
 */
const ROW_ID = Symbol('leaderboard row id');

/**
 * The row an item of `leaderboard.rows` was made from, so that a node a style drew for the item
 * can be told from the row it shows (the monitor selects a row by clicking it). Undefined for an
 * item of another list, and for the play's own row.
 */
export function rowIdOfItem(item: unknown): RowId | undefined {
  return typeof item === 'object' && item !== null
    ? (item as { [ROW_ID]?: RowId })[ROW_ID]
    : undefined;
}

export function avatarRef(sources: Readonly<WidgetSources> | null, userId: number | null): Value {
  const sha256 = avatarOf(sources, userId);
  return sha256 === null ? null : { kind: 'image', source: 'avatar', id: sha256 };
}

/** A grade's colour as the HUD draws it (`gradeColour` of the core). */
export function gradeColourOf(grade: ReplayGrade): Value {
  return colourOfHex(`#${gradeColour(grade).toString(16).padStart(6, '0')}`);
}

/** The icons of the skin as `row` has them: for a mod set to a rate of its own only when the row's speed is written beside it. */
function iconsOf(
  row: Readonly<LeaderboardRow>,
  icons: ModIconLookup | null,
  speedBeside: boolean,
): ModIconLookup | null {
  return speedBeside && row.rate !== undefined ? icons : withoutIconsFor(icons, row.rateMods ?? []);
}

/** Whether the skin has an icon for at least one of the row's mods. */
function hasIconFor(
  row: Readonly<LeaderboardRow>,
  icons: ModIconLookup | null,
  speedBeside: boolean,
): boolean {
  const own = iconsOf(row, icons, speedBeside);
  return own !== null && shownRowMods(row).some((acronym) => own(acronym) !== null);
}

/**
 * The mods a row shows, as acronyms in the order players write them: its own, without Classic (it
 * is on every stable replay).
 */
function shownRowMods(row: Readonly<LeaderboardRow>): string[] {
  return acronymsInWrittenOrder(row.mods)
    .filter((mod) => mod !== 'CL')
    .slice(0, STYLE_PACK_LIMITS.mods);
}

/**
 * The mods of the rows as the items of `leaderboard.rowMods`: each row's mods one after the other,
 * in the order of the rows, at most `leaderboardRowMods` of them. A row's `modStart` and `modEnd`
 * say which are its (`rowModSpans`).
 */
export function leaderboardRowMods(
  rows: readonly LeaderboardRow[],
  icons: ModIconLookup | null = null,
  speedBeside = false,
): Item[] {
  return rows
    .slice(0, STYLE_PACK_LIMITS.leaderboardRows)
    .flatMap((row) => {
      const own = iconsOf(row, icons, speedBeside);
      return shownRowMods(row).map((acronym) => modItem(acronym, own));
    })
    .slice(0, STYLE_PACK_LIMITS.leaderboardRowMods);
}

/** Where each row's mods are in the list `leaderboardRowMods` gives for `rows`: from and up to, in the order of the rows. */
function rowModSpans(rows: readonly LeaderboardRow[]): (readonly [number, number])[] {
  const cap = STYLE_PACK_LIMITS.leaderboardRowMods;
  let at = 0;
  return rows.map((row): readonly [number, number] => {
    const start = Math.min(at, cap);
    at += shownRowMods(row).length;
    return [start, Math.min(at, cap)];
  });
}

export const playerOfPlay = (sources: Readonly<WidgetSources> | null): PlayPlayer => ({
  userId: sources?.player?.userId ?? null,
  name: sources?.playerName ?? '',
});

/** The website player whose picture a row shows; null when none is known. */
export function websitePlayerOf(row: Readonly<LeaderboardRow>, play: PlayPlayer): number | null {
  return row.userId ?? (isRowOfPlayer(row, play) ? play.userId : null) ?? row.pictureOf ?? null;
}

/**
 * The rows of a leaderboard as the items of `leaderboard.rows`, at most `leaderboardRows` of
 * them. The rows of the play's player (`isRowOfPlayer`) show the name and the picture `player`
 * gives, the leaderboard clip's own values for the player, unless the clip typed a name or picture
 * for that row; the other rows are the website's, with what the clip typed for them.
 */
export function leaderboardRowItems(
  rows: readonly LeaderboardRow[],
  sources: Readonly<WidgetSources> | null,
  client: RulesClient,
  player?: Readonly<PlayerOverrides>,
  icons: ModIconLookup | null = null,
  speedBeside = false,
): Item[] {
  const shown = rows.slice(0, STYLE_PACK_LIMITS.leaderboardRows);
  const spans = rowModSpans(shown);
  const play = playerOfPlay(sources);
  return shown.map((row, at): Item => {
    // The play's own row is the player, and so are the player's other scores: they show the
    // leaderboard clip's own name and picture, except for what was typed for the row itself.
    const isPlayer = isRowOfPlayer(row, play);
    const own = isPlayer ? playerValues(player, { name: row.username, online: null }) : null;
    const website = (): Value => avatarRef(sources, websitePlayerOf(row, play));
    const typed = row.typed;
    const avatar: PlayerPicture =
      typed?.avatar !== undefined
        ? typed.avatar.asset === null
          ? null
          : { source: 'own', asset: typed.avatar.asset, frame: typed.avatar.frame }
        : (own?.avatar ?? { source: 'data' });
    const made: Item = {
      rank: row.rank,
      'rank.text': rankText(row.rank),
      name: typed?.name === true ? row.username : (own?.name ?? row.username),
      avatar: playerPictureValue(avatar, website),
      pp: row.pp,
      score: row.score,
      'score.total': row.total,
      accuracy: row.accuracy,
      'combo.max': row.maxCombo,
      'count.miss': row.misses,
      mods: acronymsInWrittenOrder(row.mods)
        .filter((mod) => mod !== 'CL')
        .join(''),
      speed: row.rate ?? null,
      modStart: spans[at]![0],
      modEnd: spans[at]![1],
      hasModIcons: hasIconFor(row, icons, speedBeside),
      grade: gradeLetter(row.grade),
      'grade.colour': gradeColourOf(row.grade),
      'accuracy.text': formatAccuracy(row.accuracy, client),
      live: row.live,
    };
    // The play's own row has no id: it is not one of the rows that are picked.
    if (row.id !== undefined) (made as { [ROW_ID]?: RowId })[ROW_ID] = row.id;
    if (row.alone === true) (made as { [ALONE]?: true })[ALONE] = true;
    return made;
  });
}
