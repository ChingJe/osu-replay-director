/**
 * A board query: which of the osu! website's scores a clip ranks the play among, how it ranks
 * them and how many of them it lists. Whatever shows the play's place on a leaderboard (a
 * leaderboard, a card, a text with `{rank}`, the thumbnail) has a query of its own, read from its
 * stored options (the data keys below), so that no clip takes its data from another.
 */

import type { OptionValue } from '../styles/option-schema.ts';
import {
  DEFAULT_MODS_FILTER,
  MODS_OPTION_KEYS,
  effectiveModsFilter,
  modsFilterFromOptions,
  modsFilterToOptions,
} from './leaderboard-filter.ts';
import type { LeaderboardModsFilter } from './leaderboard-filter.ts';
import { DEFAULT_LEADERBOARD_ORDER } from './leaderboard-order.ts';
import {
  DEFAULT_LEADERBOARD_SIZE,
  LEADERBOARD_SIZE_KEY,
  leaderboardSizeFrom,
} from './leaderboard-size.ts';
import type { LeaderboardSize } from './leaderboard-size.ts';
import type { LeaderboardOrder } from './widget-data.ts';

/** Which scores a board lists and how it ranks them. */
export interface BoardQuery {
  order: LeaderboardOrder;
  /** How many of the scores the API gave the board lists. */
  size: LeaderboardSize;
  mods: LeaderboardModsFilter;
}

/** The global leaderboard ranked by pp: what an owner that stored nothing asks for. */
export const DEFAULT_BOARD_QUERY: Readonly<BoardQuery> = Object.freeze({
  order: DEFAULT_LEADERBOARD_ORDER,
  size: DEFAULT_LEADERBOARD_SIZE,
  mods: DEFAULT_MODS_FILTER,
});

/** The option key that holds what the board ranks by. */
export const BOARD_ORDER_KEY = 'order';

/** The option keys of a board query, in the order the inspector lists them. */
export const BOARD_DATA_KEYS: readonly string[] = Object.freeze([
  BOARD_ORDER_KEY,
  LEADERBOARD_SIZE_KEY,
  MODS_OPTION_KEYS.mode,
  MODS_OPTION_KEYS.combos,
  MODS_OPTION_KEYS.hd,
  MODS_OPTION_KEYS.sd,
  MODS_OPTION_KEYS.pf,
]);

/** Whether the option `key` is one of the keys that store a board query. */
export function isBoardDataKey(key: string): boolean {
  return BOARD_DATA_KEYS.includes(key);
}

/** The query the option values `options` hold; what is missing or not valid reads as the default. */
export function boardQueryFromOptions(options: Readonly<Record<string, unknown>>): BoardQuery {
  const order = options[BOARD_ORDER_KEY];
  return {
    order: order === 'pp' || order === 'score' ? order : DEFAULT_LEADERBOARD_ORDER,
    size: leaderboardSizeFrom(options[LEADERBOARD_SIZE_KEY]),
    mods: modsFilterFromOptions(options),
  };
}

/** The option values that store `query` (the seven data keys). */
export function boardQueryToOptions(query: Readonly<BoardQuery>): Record<string, OptionValue> {
  return {
    [BOARD_ORDER_KEY]: query.order,
    [LEADERBOARD_SIZE_KEY]: String(query.size),
    ...modsFilterToOptions(query.mods),
  };
}

/**
 * What names a query for the purpose of loading and keeping boards: its order, its size and the
 * part of the filter that decides the scores (a global filter has no use for its switches).
 */
export function boardQueryKey(query: Readonly<BoardQuery>): string {
  // Asked for every element on every frame: a query object is made once and read many times.
  let key = keys.get(query);
  if (key === undefined) {
    key = JSON.stringify([query.order, query.size, effectiveModsFilter(query.mods)]);
    keys.set(query, key);
  }
  return key;
}

/** The key of each query object made so far (queries are not changed once made). */
const keys = new WeakMap<Readonly<BoardQuery>, string>();
