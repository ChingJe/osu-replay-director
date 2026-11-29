/**
 * The options of an element that was stored, made whole (`resolveStoredOptions`): what the
 * project draws, what an export carries and what a layout preset is compared with.
 */

import { MISSING_LEADERBOARD_ORDER } from '../widgets/leaderboard-order.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import { isPlainObject } from '../field-checks.ts';
import type { StyleDefinition } from '../styles/registry.ts';

/**
 * `stored` completed with the defaults of `style`'s options, except that a leaderboard of the
 * application's styles stored without `order` ranks by score, as it did when it was stored (a
 * new one ranks by pp). The style of an installed pack has the default it declares.
 */
export function resolveStoredOptions(
  style: Pick<StyleDefinition, 'id' | 'type' | 'options'>,
  stored: unknown,
): ReturnType<typeof resolveOptions> {
  const leaderboard =
    style.type === 'leaderboard' &&
    style.id.startsWith('builtin:') &&
    style.options.some((spec) => spec.key === 'order') &&
    !(isPlainObject(stored) && Object.hasOwn(stored, 'order'));
  return resolveOptions(
    style.options,
    leaderboard
      ? { ...(isPlainObject(stored) ? stored : {}), order: MISSING_LEADERBOARD_ORDER }
      : stored,
  );
}
