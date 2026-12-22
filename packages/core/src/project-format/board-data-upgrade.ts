/**
 * What the upgrade of a stored project, layout preset or export job writes about the board each
 * clip ranks the play among. Before, the place on the leaderboard was worked out from the first
 * leaderboard clip that was on, and every clip and the thumbnail that showed it took the order,
 * the size and the mods filter from there. Now each of them keeps its own, so the upgrade finds
 * that first clip's query (`Q`) and writes it into every one of them: they all draw what they
 * drew.
 */

import { isPlainObject } from '../field-checks.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { StyledType } from '../styles/element-types.ts';
import {
  BOARD_DATA_KEYS,
  DEFAULT_BOARD_QUERY,
  boardQueryToOptions,
} from '../widgets/board-query.ts';
import type { BoardQuery } from '../widgets/board-query.ts';
import { leaderboardOrderOf } from '../widgets/leaderboard-order.ts';
import { leaderboardSizeFrom } from '../widgets/leaderboard-size.ts';
import { LEADERBOARD_SIZE_KEY } from '../widgets/leaderboard-size.ts';
import { modsFilterFromOptions } from '../widgets/leaderboard-filter.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import { MISSING_LEADERBOARD_ORDER } from '../stored-looks/added-options.ts';
import type { LookStep } from '../stored-looks/stored-owners.ts';

/** A stored leaderboard clip, as far as finding the first one needs. */
export interface StoredBoardClip {
  readonly start: number;
  readonly trackIndex: number;
  readonly styleId: string;
  readonly options: Readonly<Record<string, unknown>>;
}

/**
 * What the leaderboard `clip` asked for as 0.2.2 read it: its order (by score where the look
 * stored none, or was drawn in a style the version did not have), the number of scores its style's
 * option says and the mods filter it stored. `clip` is already completed with the options its
 * style gained.
 */
function legacyBoardQuery(styles: StyleRegistry, clip: StoredBoardClip): BoardQuery {
  const { style, warning } = resolveStyle(styles, 'leaderboard', clip.styleId);
  const stored = clip.options;
  // A style 0.2.2 did not have, or of another type, was drawn in the default one from nothing stored:
  // by score, listing the most.
  if (style === null || warning !== null) {
    return {
      ...DEFAULT_BOARD_QUERY,
      order: MISSING_LEADERBOARD_ORDER,
      mods: modsFilterFromOptions(stored),
    };
  }
  const values = resolveStoredOptions(style, stored).values;
  const order = values.order;
  return {
    order: leaderboardOrderOf(order, MISSING_LEADERBOARD_ORDER),
    size: leaderboardSizeFrom(values[LEADERBOARD_SIZE_KEY]),
    mods: modsFilterFromOptions(stored),
  };
}

/**
 * The first leaderboard clip that is on (enabled, on a track that is on) by start and, at the
 * same start, the lower track; its query as 0.2.2 read it. None is on: the global leaderboard by
 * pp, which is what the place of a video without a leaderboard was.
 */
export function firstBoardQuery(
  styles: StyleRegistry,
  clips: readonly StoredBoardClip[],
): BoardQuery {
  const first = [...clips].sort((a, b) => a.start - b.start || a.trackIndex - b.trackIndex)[0];
  return first === undefined ? { ...DEFAULT_BOARD_QUERY } : legacyBoardQuery(styles, first);
}

/**
 * The leaderboard clips of a stored time line that are on, for {@link firstBoardQuery}; whatever
 * is not shaped like a clip is passed over.
 */
export function onLeaderboardClips(video: unknown): StoredBoardClip[] {
  if (!Array.isArray(video)) return [];
  return video.flatMap((track: unknown, trackIndex): StoredBoardClip[] => {
    if (!isPlainObject(track) || track.disabled === true || !Array.isArray(track.clips)) return [];
    return track.clips.flatMap((clip: unknown): StoredBoardClip[] => {
      if (
        !isPlainObject(clip) ||
        clip.kind !== 'element' ||
        clip.type !== 'leaderboard' ||
        clip.disabled === true ||
        typeof clip.styleId !== 'string' ||
        !isPlainObject(clip.options) ||
        typeof clip.start !== 'number'
      ) {
        return [];
      }
      return [{ start: clip.start, trackIndex, styleId: clip.styleId, options: clip.options }];
    });
  });
}

/** Whether a style of `styles` has the options that store a board query. */
function hasBoardData(styles: StyleRegistry, type: StyledType, styleId: string): boolean {
  const style = styles.get(styleId);
  return (
    style !== undefined &&
    style.type === type &&
    BOARD_DATA_KEYS.every((key) => style.options.some((spec) => spec.key === key))
  );
}

/**
 * The step that writes `query` into every look that has a board of its own: a leaderboard (a
 * style this version does not have included, which gets it as soon as the style is back), and
 * every other look whose style has the data options. A look whose style lacks them is left alone.
 */
export function boardDataStep(styles: StyleRegistry, query: BoardQuery): LookStep {
  const values: Record<string, OptionValue> = boardQueryToOptions(query);
  return ({ type, styleId, options }) => {
    if (type !== 'leaderboard' && !hasBoardData(styles, type as StyledType, styleId))
      return options;
    const same = Object.entries(values).every(([key, value]) => options[key] === value);
    return same ? options : { ...options, ...values };
  };
}
