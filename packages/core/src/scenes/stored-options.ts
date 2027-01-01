/**
 * The options of an element that was stored, made whole (`resolveStoredOptions`): what the
 * project draws, what an export carries and what a layout preset is compared with. Also the one
 * rule for which board a stored clip ranks the play among (`boardQueryOf`).
 */

import {
  BOARD_DATA_KEYS,
  BOARD_SCORES_FROM_KEY,
  boardQueryFromOptions,
  boardQueryKey,
  leaderboardQueryFromOptions,
} from '../widgets/board-query.ts';
import type { BoardQuery } from '../widgets/board-query.ts';
import type { BoardRows } from '../widgets/board-rows.ts';
import { COMPARE_KEY, LEFT_PLAY_KEY } from '../styles/comparison-option.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import { isPlainObject } from '../field-checks.ts';
import { PLAYER_FIELDS } from '../styles/player-overrides.ts';
import { playerFieldsOfNames, playerNamesInText } from '../styles/player-names.ts';
import type { BeatmapField } from '../styles/beatmap-overrides.ts';
import type { PlayerField } from '../styles/player-overrides.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import type { StyledType } from '../styles/element-types.ts';
import type { TextToken } from '../text-template.ts';

/**
 * `stored` completed with the defaults of `style`'s options. (A look stored before an option
 * existed was given the value it had then when the project was opened: see
 * `project-format/upgrade.ts`; nothing is filled in as it is drawn.)
 */
export function resolveStoredOptions(
  style: Pick<StyleDefinition, 'id' | 'type' | 'options'>,
  stored: unknown,
): ReturnType<typeof resolveOptions> {
  return resolveOptions(style.options, isPlainObject(stored) ? stored : {});
}

/** What a clip has of its own that names a board: its type or scene, its style and the stored options. */
export interface BoardOwner {
  readonly type: StyledType;
  readonly styleId: string;
  readonly options: unknown;
  /** The rows a leaderboard clip changed; they are part of the board it draws. */
  readonly rows?: Readonly<BoardRows> | undefined;
}

/**
 * Which board the clip `owner` ranks the play among: the order, size and mods filter its own
 * Data options hold, as {@link resolveStoredOptions} makes them (a style it falls back to when its
 * own is not known, with that style's options). An owner whose style has no such options asks for
 * the global leaderboard by pp. The data a clip is loaded for, the inspector and the drawing read
 * the query here, so that they never disagree.
 */
export function boardQueryOf(styles: StyleRegistry, owner: BoardOwner): BoardQuery {
  const { style, warning } = resolveStyle(styles, owner.type, owner.styleId, owner);
  const stored = isPlainObject(owner.options) ? owner.options : {};
  // A style this version does not have is drawn in the type's default, but what the clip stored
  // of its data stays what it asks for.
  const values =
    style === null || warning !== null ? stored : resolveStoredOptions(style, stored).values;
  // Only a leaderboard lists rows: the rows are part of the board it draws.
  return owner.type === 'leaderboard'
    ? leaderboardQueryFromOptions(values, owner.rows)
    : boardQueryFromOptions(values);
}

/**
 * Whether the clip `owner` shows the play's place on a leaderboard, so that it needs the board
 * its query names: a leaderboard, the thumbnail, a style that reads the place (its `needs` say
 * `board`) and a text the user wrote `{rank}` in. What does not read it is drawn without a board, whatever its
 * Data options say.
 */
export function readsBoard(styles: StyleRegistry, owner: BoardOwner): boolean {
  const { style } = resolveStyle(styles, owner.type, owner.styleId, owner);
  if (style === null) return false;
  // The thumbnail's place (`{rank}`, the `#1` badge, the caption) is the play's whatever its style reads.
  if (owner.type === 'leaderboard' || owner.type === 'thumbnail') return true;
  if (style.needs.includes('board')) return true;
  return writesToken(styles, owner, 'rank');
}

/** Whether a text option of the clip `owner`, as the options are resolved, has the token `{token}`. */
export function writesToken(styles: StyleRegistry, owner: BoardOwner, token: TextToken): boolean {
  const { style, warning } = resolveStyle(styles, owner.type, owner.styleId, owner);
  if (style === null) return false;
  const { values } = resolveStoredOptions(style, warning === null ? owner.options : {});
  return style.options.some(
    (spec) =>
      spec.kind === 'template' &&
      typeof values[spec.key] === 'string' &&
      (values[spec.key] as string).includes(`{${token}}`),
  );
}

/**
 * The player values the clip `owner` shows, as the fields it can override: those its style reads
 * (`StyleDefinition.players`) and those a text option of it writes with a token (`{player}`,
 * `{player.pp}`), as the options are resolved (a style it falls back to has its defaults). What
 * does not show a value is drawn without it, whatever the clip stored.
 */
export function playerFieldsOf(styles: StyleRegistry, owner: BoardOwner): PlayerField[] {
  const { style, warning } = resolveStyle(styles, owner.type, owner.styleId, owner);
  if (style === null) return [];
  const names: string[] = [];
  const { values } = resolveStoredOptions(style, warning === null ? owner.options : {});
  for (const spec of style.options) {
    const value = values[spec.key];
    if (spec.kind === 'template' && typeof value === 'string')
      names.push(...playerNamesInText(value));
  }
  const fields = new Set([...(style.players ?? []), ...playerFieldsOfNames(names)]);
  return PLAYER_FIELDS.filter((field) => fields.has(field));
}

/** The website's beatmap values the clip `owner` shows: the fields it can have of its own. */
export function beatmapFieldsOf(
  styles: StyleRegistry,
  owner: Readonly<Pick<BoardOwner, 'type' | 'styleId' | 'options'>>,
): readonly BeatmapField[] {
  return resolveStyle(styles, owner.type, owner.styleId, owner).style?.beatmapFields ?? [];
}

/**
 * The boards `owners` ask for, each once (by what the query decides), for the owners that read
 * one: what the player and an export load of the website.
 */
export function boardQueriesOf(styles: StyleRegistry, owners: Iterable<BoardOwner>): BoardQuery[] {
  const queries = new Map<string, BoardQuery>();
  for (const owner of owners) {
    if (!readsBoard(styles, owner)) continue;
    const query = boardQueryOf(styles, owner);
    queries.set(boardQueryKey(query), query);
  }
  return [...queries.values()];
}

/**
 * What a clip drawn in a style that fell back (its own is not installed) keeps of what it stored:
 * the board data, which the fallback style has the options for, and of two plays which one is on
 * the left and what they are compared by. The rest is the style's defaults, as it is drawn, but
 * the place on a leaderboard is the clip's own, so that the drawing, the loading of the website's
 * data and an export job all ask for the same board.
 */
export function keptByStandIn(
  style: Pick<StyleDefinition, 'options'>,
  stored: unknown,
): Record<string, unknown> {
  const given = isPlainObject(stored) ? stored : {};
  const ofPlays = style.options.some(({ key }) => key === LEFT_PLAY_KEY)
    ? [LEFT_PLAY_KEY, COMPARE_KEY]
    : [];
  return Object.fromEntries(
    [...BOARD_DATA_KEYS, BOARD_SCORES_FROM_KEY, ...ofPlays]
      .filter((key) => Object.hasOwn(given, key) && style.options.some((spec) => spec.key === key))
      .map((key) => [key, given[key]]),
  );
}
