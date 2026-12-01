/**
 * The options of an element that was stored, made whole (`resolveStoredOptions`): what the
 * project draws, what an export carries and what a layout preset is compared with. Also the one
 * rule for what a stored leaderboard ranks by (`leaderboardOrderOf`) and how many scores it lists
 * (`leaderboardSizeOf`).
 */

import { MISSING_LEADERBOARD_ORDER } from '../widgets/leaderboard-order.ts';
import {
  DEFAULT_LEADERBOARD_SIZE,
  LEADERBOARD_SIZE_KEY,
  leaderboardSizeFrom,
} from '../widgets/leaderboard-size.ts';
import type { LeaderboardSize } from '../widgets/leaderboard-size.ts';
import {
  OTHER_ROWS_KEY,
  OTHER_ROWS_LOOKS,
  OTHER_ROWS_LOOK_KEY,
  OTHER_ROWS_UNDIMMED,
} from '../widgets/leaderboard-other-rows.ts';
import type { LeaderboardOrder } from '../widgets/widget-data.ts';
import { acceptsValue, resolveOptions } from '../styles/option-schema.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import { isPlainObject } from '../field-checks.ts';
import { isLeaderboardFilterKey } from '../style-packs/leaderboard-filter-options.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';

/**
 * The options a look of the application's own styles has when it was stored without them,
 * where that differs from what a new look has (a style's default): the value the look had
 * before the option existed, so that a stored look still draws as it did. An option not listed
 * here takes the style's default.
 */
function missingValues(
  style: Pick<StyleDefinition, 'id' | 'type' | 'options'>,
): Record<string, OptionValue> {
  if (!style.id.startsWith('builtin:')) return {};
  // A leaderboard stored before it could rank by pp ranked by score (a new one ranks by pp), and
  // before it could dim the other rows it drew them as they were (a new one dims them).
  if (style.type === 'leaderboard') {
    return {
      order: MISSING_LEADERBOARD_ORDER,
      [OTHER_ROWS_KEY]: OTHER_ROWS_UNDIMMED,
      [OTHER_ROWS_LOOK_KEY]: OTHER_ROWS_LOOKS.earlier,
    };
  }
  // The results card gained its credit line in 0.2.0; a card stored earlier has none.
  if (style.type === 'results') return { credit: false };
  return {};
}

/**
 * `stored` completed with the defaults of `style`'s options, except the options of
 * {@link missingValues} that are not usable in `stored` (none, or no choice of the option): they
 * take the value the look had when it was stored. The style of an installed pack has the default
 * it declares for both.
 */
export function resolveStoredOptions(
  style: Pick<StyleDefinition, 'id' | 'type' | 'options'>,
  stored: unknown,
): ReturnType<typeof resolveOptions> {
  const given = isPlainObject(stored) ? stored : {};
  const filled: Record<string, OptionValue> = {};
  for (const [key, value] of Object.entries(missingValues(style))) {
    const spec = style.options.find((entry) => entry.key === key);
    if (spec !== undefined && !(Object.hasOwn(given, key) && acceptsValue(spec, given[key]))) {
      filled[key] = value;
    }
  }
  return resolveOptions(style.options, { ...given, ...filled });
}

/**
 * What the leaderboard element `look` ranks by: the `order` it is drawn with, as
 * {@link resolveStoredOptions} makes it (the style it falls back to when its own is not known,
 * with that style's options). A style without an `order` option, or whose choices are not pp or
 * score, ranks by score as an element stored without an order does. The data the leaderboard is
 * loaded for and the inspector read the order here, so that they never disagree with what is drawn.
 */
export function leaderboardOrderOf(
  styles: StyleRegistry,
  look: Readonly<{ styleId: string; options: unknown }>,
): LeaderboardOrder {
  const { style, warning } = resolveStyle(styles, 'leaderboard', look.styleId);
  if (style === null) return MISSING_LEADERBOARD_ORDER;
  const { order } = resolveStoredOptions(style, warning === null ? look.options : {}).values;
  return order === 'pp' || order === 'score' ? order : MISSING_LEADERBOARD_ORDER;
}

/**
 * How many scores the leaderboard element `look` lists, read as {@link leaderboardOrderOf} reads
 * the order: as the look is drawn, with the style's option. An element stored without the option
 * (by an earlier version), or in a style that has none, lists the most.
 */
export function leaderboardSizeOf(
  styles: StyleRegistry,
  look: Readonly<{ styleId: string; options: unknown }>,
): LeaderboardSize {
  const { style, warning } = resolveStyle(styles, 'leaderboard', look.styleId);
  if (style === null) return DEFAULT_LEADERBOARD_SIZE;
  const values = resolveStoredOptions(style, warning === null ? look.options : {}).values;
  return leaderboardSizeFrom(values[LEADERBOARD_SIZE_KEY]);
}

/**
 * Whether the option `key` is one of a leaderboard's data settings: what it ranks by, how many
 * scores it lists, and which mods' scores (the filter). They are shared by every leaderboard of a
 * video, stay when the style changes, and the inspector draws them in a section of their own.
 */
export function isLeaderboardDataKey(key: string): boolean {
  return key === 'order' || key === LEADERBOARD_SIZE_KEY || isLeaderboardFilterKey(key);
}
