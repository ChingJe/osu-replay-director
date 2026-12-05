/**
 * Which values of a row of scores a style shows, told from the names its pack reads in the items
 * of its lists (`StyleReads`): the rows of a leaderboard and the player's best scores on a results
 * card. A clip can type a value for a row; a style that never reads that value draws nothing of
 * it. The answer comes from the pack alone, so it holds for every play and every value of the
 * style's options; only the order a leaderboard is in fact ranked by changes what one name
 * means.
 */

import type { StyleReads } from '../styles/registry.ts';
import type { LeaderboardOrder } from '../widgets/widget-data.ts';

/**
 * The values of a leaderboard's row, in the order they are listed.
 */
export const BOARD_ROW_FIELDS = [
  'name',
  'avatar',
  'grade',
  'mods',
  'accuracy',
  'combo',
  'misses',
  'pp',
  'score',
] as const;
export type BoardRowField = (typeof BOARD_ROW_FIELDS)[number];

/**
 * The values of one of the player's best scores, in the order they are listed.
 */
export const TOP_PLAY_FIELDS = [
  'title',
  'version',
  'cover',
  'grade',
  'mods',
  'accuracy',
  'combo',
  'pp',
  'date',
] as const;
export type TopPlayField = (typeof TOP_PLAY_FIELDS)[number];

/** The lists whose items are the rows of a leaderboard: all of them, and the window of a follow. */
const BOARD_ROW_LISTS = ['leaderboard.rows', 'follow.rows'] as const;
/** The list whose items are the player's best scores. */
const TOP_PLAYS_LIST = 'online.topPlays';

/** The name that shows each value of a leaderboard's row, whatever the board is ranked by. */
const BOARD_ROW_NAMES: Readonly<Record<BoardRowField, readonly string[]>> = {
  name: ['item.name'],
  avatar: ['item.avatar'],
  grade: ['item.grade'],
  // A row holds its mods as text, and says where its mods are in the list of all the rows' mods.
  mods: ['item.mods', 'item.modStart', 'item.modEnd'],
  accuracy: ['item.accuracy'],
  combo: ['item.combo.max'],
  misses: ['item.count.miss'],
  pp: ['item.pp'],
  score: ['item.score.total'],
};
/** The value of a row in the units of the board's order: its pp or its score, as the clip ranks. */
const ORDER_VALUE = 'item.score';

/**
 * The names that show each value of a best score. A row holds no mods of its own: it says where
 * its mods start and end in the list of all the rows' mods.
 */
const TOP_PLAY_NAMES: Readonly<Record<TopPlayField, readonly string[]>> = {
  title: ['item.title'],
  version: ['item.version'],
  cover: ['item.cover'],
  grade: ['item.grade'],
  mods: ['item.modStart', 'item.modEnd'],
  accuracy: ['item.accuracy'],
  combo: ['item.combo.max'],
  pp: ['item.pp'],
  date: ['item.ago'],
};

/** A form of a value, which reads the value itself: its text, or the colour it is drawn in. */
const FORM = /^(item\..+)\.(?:text|colour)$/;

/** The values behind the names read in the items of `lists`: a form of a value is the value. */
function valuesRead(reads: StyleReads, lists: readonly string[]): Set<string> {
  const names = new Set<string>();
  for (const list of lists) {
    for (const name of reads.items[list] ?? []) names.add(name.replace(FORM, '$1'));
  }
  return names;
}

/**
 * The values of a leaderboard's row that a style with `reads` shows on a board ranked by `order`
 * (the mods count as shown by a style that reads the list of the rows' mods anywhere, too):
 * the order the rows are in fact ranked by, which is not always the one the clip asks for (a
 * board asked to rank by pp ranks by score on a beatmap whose scores have no pp) and never a
 * parameter of the style. The row's value in the units of the order is its pp on a board ranked
 * by pp and its score on one ranked by score.
 */
export function boardRowFieldsRead(reads: StyleReads, order: LeaderboardOrder): BoardRowField[] {
  const names = valuesRead(reads, BOARD_ROW_LISTS);
  const ordered: BoardRowField = order === 'pp' ? 'pp' : 'score';
  return BOARD_ROW_FIELDS.filter(
    (field) =>
      BOARD_ROW_NAMES[field].some((name) => names.has(name)) ||
      (field === ordered && names.has(ORDER_VALUE)) ||
      (field === 'mods' && reads.rowMods),
  );
}

/**
 * The values of one of the player's best scores that a style with `reads` shows. The mods count
 * as shown by a style that reads the list of the rows' mods anywhere, too.
 */
export function topPlayFieldsRead(reads: StyleReads): TopPlayField[] {
  const names = valuesRead(reads, [TOP_PLAYS_LIST]);
  return TOP_PLAY_FIELDS.filter(
    (field) =>
      TOP_PLAY_NAMES[field].some((name) => names.has(name)) ||
      (field === 'mods' && reads.topPlayMods),
  );
}
