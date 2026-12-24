/**
 * A board query: which of the osu! website's scores a clip ranks the play among, how it ranks
 * them and how many of them it lists. Whatever shows the play's place on a leaderboard (a
 * leaderboard, a card, a text with `{rank}`, the thumbnail) has a query of its own, read from its
 * stored options (the data keys below), so that no clip takes its data from another.
 */

import type { OptionValue } from '../styles/option-schema.ts';
import { noRows } from './board-rows.ts';
import type { BoardRows } from './board-rows.ts';
import {
  DEFAULT_MODS_FILTER,
  MODS_OPTION_KEYS,
  effectiveModsFilter,
  modsFilterFromOptions,
  modsFilterToOptions,
} from './leaderboard-filter.ts';
import type { LeaderboardModsFilter } from './leaderboard-filter.ts';
import { DEFAULT_LEADERBOARD_ORDER, leaderboardOrderOf } from './leaderboard-order.ts';
import {
  DEFAULT_LEADERBOARD_SIZE,
  LEADERBOARD_SIZE_KEY,
  leaderboardSizeFrom,
} from './leaderboard-size.ts';
import type { LeaderboardSize } from './leaderboard-size.ts';
import type { LeaderboardOrder } from './widget-data.ts';

/**
 * The website's scores, chosen. Not `website`: 0.3.0 stored that on every leaderboard, chosen or
 * not (see `stored-looks/added-options.ts`).
 */
export const WEBSITE_SCORES = 'osuWebsite';

/** Where a leaderboard takes its scores from: the website's, the library's replays, or both. */
export const SCORES_FROM = [WEBSITE_SCORES, 'local', 'both'] as const;
export type ScoresFrom = (typeof SCORES_FROM)[number];

/** Where every board that is not a leaderboard's takes its scores from. */
export const DEFAULT_SCORES_FROM: ScoresFrom = WEBSITE_SCORES;

/** What stands in for the source of a leaderboard nobody chose one for. */
export type UnsetScoresFrom = Exclude<ScoresFrom, 'both'>;

/**
 * The option key that holds where a leaderboard takes its scores from (a leaderboard has it only).
 */
export const BOARD_SCORES_FROM_KEY = 'scoresFrom';

/** Which scores a board lists and how it ranks them. */
export interface BoardQuery {
  order: LeaderboardOrder;
  /** How many of the scores the API gave the board lists. */
  size: LeaderboardSize;
  mods: LeaderboardModsFilter;
  /**
   * Where the scores come from; absent: the website. A leaderboard's own setting; `unset`: nobody
   * chose one, and what stands in for it depends on the osu! API ({@link UnsetScoresFrom}).
   */
  scoresFrom?: ScoresFrom | 'unset';
  /** A leaderboard asks: where the website has no board it still draws the play's row. */
  leaderboard?: true;
  /**
   * The rows the clip changed (a leaderboard only): they decide which rows of the scores the
   * board lists and what they show, not which scores are asked of the website.
   */
  rows?: BoardRows;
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
  return BOARD_DATA_KEYS.includes(key) || key === BOARD_SCORES_FROM_KEY;
}

/** A query whose source is known. */
export type SourcedQuery = Omit<BoardQuery, 'scoresFrom'> & { scoresFrom?: ScoresFrom };

/** `query` with `unset` for a source nobody chose. */
export function sourcedQuery(
  query: Readonly<BoardQuery>,
  unset: UnsetScoresFrom,
): Readonly<SourcedQuery> {
  const { scoresFrom, ...rest } = query;
  if (scoresFrom === undefined) return rest;
  const from = scoresFrom === 'unset' ? unset : scoresFrom;
  return from === DEFAULT_SCORES_FROM ? rest : { ...rest, scoresFrom: from };
}

/** Where `query` takes its scores from. */
export function scoresFromOf(query: Readonly<Pick<SourcedQuery, 'scoresFrom'>>): ScoresFrom {
  return query.scoresFrom ?? DEFAULT_SCORES_FROM;
}

/** Whether `query` lists the website's scores (they are asked of the website). */
export function usesWebsite(query: Readonly<Pick<SourcedQuery, 'scoresFrom'>>): boolean {
  return scoresFromOf(query) !== 'local';
}

/** Whether `query` lists the library's replays (they are read from the library). */
export function usesLocal(query: Readonly<Pick<SourcedQuery, 'scoresFrom'>>): boolean {
  return scoresFromOf(query) !== WEBSITE_SCORES;
}

/** The source the option values `options` of a leaderboard hold; null: nobody chose one. */
export function chosenScoresFrom(options: Readonly<Record<string, unknown>>): ScoresFrom | null {
  return SCORES_FROM.find((candidate) => candidate === options[BOARD_SCORES_FROM_KEY]) ?? null;
}

/** The query the option values `options` hold; what is missing or not valid reads as the default. */
export function boardQueryFromOptions(options: Readonly<Record<string, unknown>>): SourcedQuery {
  const order = options[BOARD_ORDER_KEY];
  const from = chosenScoresFrom(options);
  return {
    order: leaderboardOrderOf(order, DEFAULT_LEADERBOARD_ORDER),
    size: leaderboardSizeFrom(options[LEADERBOARD_SIZE_KEY]),
    mods: modsFilterFromOptions(options),
    // Only what is not the website's is written on the query: a clip of the website's is the
    // query every clip had before there was a choice.
    ...(from === null || from === DEFAULT_SCORES_FROM ? {} : { scoresFrom: from }),
  };
}

/** {@link boardQueryFromOptions} for a leaderboard with the rows it changed. */
export function leaderboardQueryFromOptions(
  options: Readonly<Record<string, unknown>>,
  rows?: Readonly<BoardRows>,
): BoardQuery {
  return {
    ...boardQueryFromOptions(options),
    ...(chosenScoresFrom(options) === null ? { scoresFrom: 'unset' } : {}),
    leaderboard: true,
    ...(rows === undefined || noRows(rows) ? {} : { rows: rows as BoardRows }),
  };
}

/**
 * The option values that store `query` (the seven data keys; where the scores come from is a
 * leaderboard's own option and is written only when it is not the website's).
 */
export function boardQueryToOptions(query: Readonly<BoardQuery>): Record<string, OptionValue> {
  return {
    [BOARD_ORDER_KEY]: query.order,
    [LEADERBOARD_SIZE_KEY]: String(query.size),
    ...modsFilterToOptions(query.mods),
    ...(query.scoresFrom === undefined || query.scoresFrom === 'unset'
      ? {}
      : { [BOARD_SCORES_FROM_KEY]: query.scoresFrom }),
  };
}

/**
 * What names a query for the purpose of loading and keeping boards: its order, its size, the part
 * of the filter that decides the scores (a global filter has no use for its switches) and, when
 * it is not the website's, where the scores come from.
 */
export function boardQueryKey(query: Readonly<BoardQuery>): string {
  // Asked for every element on every frame: a query object is made once and read many times.
  let key = keys.get(query);
  if (key === undefined) {
    const from = query.scoresFrom ?? DEFAULT_SCORES_FROM;
    key = JSON.stringify([
      query.order,
      query.size,
      effectiveModsFilter(query.mods),
      ...(from === DEFAULT_SCORES_FROM ? [] : [from]),
    ]);
    keys.set(query, key);
  }
  return key;
}

/** The key of each query object made so far (queries are not changed once made). */
const keys = new WeakMap<Readonly<BoardQuery>, string>();

/** A number for each set of rows seen, so that the same rows have the same view key. */
const rowsIds = new WeakMap<object, number>();
let rowsMade = 0;

/**
 * What names the board a query makes for drawing: {@link boardQueryKey}, whether a leaderboard
 * draws it and the rows it changes.
 * Queries with the same data but other rows load the same scores and draw other boards. The rows
 * are told apart by identity (stored rows are not changed, an edit makes new ones).
 */
export function boardViewKey(query: Readonly<BoardQuery>): string {
  const key = `${boardQueryKey(query)}${query.leaderboard === true ? '+' : ''}`;
  // Rows that change nothing make the board the scores give.
  if (query.rows === undefined || noRows(query.rows)) return key;
  let id = rowsIds.get(query.rows);
  if (id === undefined) {
    id = ++rowsMade;
    rowsIds.set(query.rows, id);
  }
  return `${key}#${id}`;
}
