/**
 * The options of an element that was stored, made whole (`resolveStoredOptions`): what the
 * project draws, what an export carries and what a layout preset is compared with. Also the one
 * rule for what a stored leaderboard ranks by (`leaderboardOrderOf`).
 */

import { MISSING_LEADERBOARD_ORDER } from '../widgets/leaderboard-order.ts';
import type { LeaderboardOrder } from '../widgets/widget-data.ts';
import { acceptsValue, resolveOptions } from '../styles/option-schema.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import { isPlainObject } from '../field-checks.ts';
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
  // A leaderboard stored before it could rank by pp ranked by score (a new one ranks by pp).
  if (style.type === 'leaderboard') return { order: MISSING_LEADERBOARD_ORDER };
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
