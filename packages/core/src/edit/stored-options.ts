/**
 * The options of an element that was stored, made whole (`resolveStoredOptions`): what the
 * project draws, what an export carries and what a layout preset is compared with. Also the one
 * rule for what a stored leaderboard ranks by (`leaderboardOrderOf`).
 */

import { MISSING_LEADERBOARD_ORDER } from '../widgets/leaderboard-order.ts';
import type { LeaderboardOrder } from '../widgets/widget-data.ts';
import { acceptsValue, resolveOptions } from '../styles/option-schema.ts';
import { isPlainObject } from '../field-checks.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';

/**
 * `stored` completed with the defaults of `style`'s options, except that a leaderboard of the
 * application's styles stored without a usable `order` (none, or one that is no choice) ranks by
 * score, as it did when it was stored (a new one ranks by pp). The style of an installed pack
 * has the default it declares for both.
 */
export function resolveStoredOptions(
  style: Pick<StyleDefinition, 'id' | 'type' | 'options'>,
  stored: unknown,
): ReturnType<typeof resolveOptions> {
  const order =
    style.type === 'leaderboard' ? style.options.find((spec) => spec.key === 'order') : undefined;
  const unusable =
    order !== undefined &&
    style.id.startsWith('builtin:') &&
    !(isPlainObject(stored) && Object.hasOwn(stored, 'order') && acceptsValue(order, stored.order));
  return resolveOptions(
    style.options,
    unusable
      ? { ...(isPlainObject(stored) ? stored : {}), order: MISSING_LEADERBOARD_ORDER }
      : stored,
  );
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
