/**
 * The options that store a board query (see `widgets/board-query.ts`): what a clip ranks the play
 * by, how many of the website's scores it lists and which mods' scores. A leaderboard style
 * declares the first two itself (`ORDER_PARAM`, `SIZE_PARAM`) and gets the filter's options from
 * the registry; a card, a text, an element that reads the place on the leaderboard and the
 * thumbnail get all of them, so that each has the data it ranks the play by.
 */

import { LEADERBOARD_SIZES, LEADERBOARD_SIZE_KEY } from '../widgets/leaderboard-size.ts';
import { DEFAULT_LEADERBOARD_SIZE } from '../widgets/leaderboard-size.ts';
import { DEFAULT_LEADERBOARD_ORDER } from '../widgets/leaderboard-order.ts';
import {
  BOARD_DATA_KEYS,
  BOARD_ORDER_KEY,
  BOARD_SCORES_FROM_KEY,
  DEFAULT_SCORES_FROM,
  WEBSITE_SCORES,
} from '../widgets/board-query.ts';
import type { OptionSpec } from '../styles/option-schema.ts';
import type { StyleParam } from './types.ts';
import { LEADERBOARD_FILTER_OPTIONS } from './leaderboard-filter-options.ts';

/** An enum that is an option of a style and a parameter of a pack alike. */
type EnumOption = Extract<OptionSpec, { kind: 'enum' }> & Extract<StyleParam, { kind: 'enum' }>;

/** What the board ranks the play by. */
export const BOARD_ORDER_OPTION = {
  key: BOARD_ORDER_KEY,
  kind: 'enum',
  label: 'Sort by',
  default: DEFAULT_LEADERBOARD_ORDER,
  choices: [
    { value: 'pp', label: 'pp' },
    { value: 'score', label: 'Score' },
  ],
} satisfies EnumOption;

/** How many of the scores the osu! API gave the board lists: 50 or 100. */
export const BOARD_SIZE_OPTION = {
  key: LEADERBOARD_SIZE_KEY,
  kind: 'enum',
  label: 'Leaderboard size',
  default: String(DEFAULT_LEADERBOARD_SIZE),
  choices: LEADERBOARD_SIZES.map((size) => ({ value: String(size), label: String(size) })),
} satisfies EnumOption;

/**
 * Where a leaderboard takes its scores from: the website's, the replays of the library, or both.
 * A leaderboard's own option (the other owners of a board have the website's), stored only once it
 * is chosen: `UnsetScoresFrom` stands in for it until then.
 */
export const BOARD_SCORES_FROM_OPTION = {
  key: BOARD_SCORES_FROM_KEY,
  kind: 'enum',
  label: 'Scores from',
  default: DEFAULT_SCORES_FROM,
  unset: true,
  choices: [
    { value: WEBSITE_SCORES, label: 'Website' },
    { value: 'local', label: 'Local replays' },
    { value: 'both', label: 'Both' },
  ],
} satisfies OptionSpec;

/** Every option of a board query, in the order of {@link BOARD_DATA_KEYS}. */
export const BOARD_DATA_OPTIONS: readonly OptionSpec[] = Object.freeze([
  BOARD_ORDER_OPTION,
  BOARD_SIZE_OPTION,
  ...LEADERBOARD_FILTER_OPTIONS,
]);

/**
 * The data options `own` (a style's own options) leaves to be added: all of them, or none when
 * the style declares one of the keys itself (a third-party style's own option of that name keeps its
 * meaning; the style then reads the place on the default board).
 */
export function boardDataOptionsFor(own: readonly OptionSpec[]): readonly OptionSpec[] {
  return own.some((spec) => BOARD_DATA_KEYS.includes(spec.key)) ? [] : BOARD_DATA_OPTIONS;
}
