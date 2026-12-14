/**
 * What a clip's option values become when the style it is drawn in is replaced by another
 * version of the same style (a style folder was saved again): the values the person changed stay,
 * and the ones they left alone follow the new version's defaults. A new style, chosen from the
 * picker, starts from defaults instead (`setLook`).
 */

import { acceptsValue } from '../styles/option-schema.ts';
import type {
  OptionSchema,
  OptionSpec,
  OptionValue,
  OptionValues,
} from '../styles/option-schema.ts';
import { isBoardDataKey } from '../widgets/board-query.ts';

/** Most option values a clip may keep (the stored form allows no more, see `checkOptionShape`). */
const MAX_KEPT_OPTIONS = 32;

/** Whether `a` and `b` are the same option value. */
function sameValue(a: OptionValue, b: OptionValue): boolean {
  return a === b;
}

/**
 * The value of one option of the new version, from what the clip holds (`held`, undefined when
 * it holds none), the option as the old version had it (`was`, undefined when it had none) and
 * as the new one has it (`spec`).
 * - Nothing held: the new default.
 * - The old default (never changed, or changed back to it): the new default. The data a clip
 *   ranks a play by (order, size, mods) is kept whatever the default is.
 * - Anything else was changed by the person: kept when the new version accepts it, else the new
 *   default.
 */
function carried(
  spec: OptionSpec,
  held: OptionValue | undefined,
  was: OptionSpec | undefined,
): OptionValue {
  if (held === undefined) return spec.default;
  const data = isBoardDataKey(spec.key);
  if (!data && was !== undefined && sameValue(held, was.default)) return spec.default;
  return acceptsValue(spec, held) ? held : spec.default;
}

/**
 * The option values of a clip drawn in the new version of its style: `values` is what the clip
 * holds, `from` and `to` the options of the version it was drawn in and of the one it comes to.
 *
 * A value of an option the new version does not have stays with the clip (it draws nothing) when
 * the person changed it, so that a later version that has the option again finds it as they left
 * it; one that was never changed is dropped, so that it follows the default of that later
 * version. A clip holds at most 32 values, the options of the new version first.
 */
export function carryOptions(
  values: OptionValues,
  from: OptionSchema,
  to: OptionSchema,
): Record<string, OptionValue> {
  const result: Record<string, OptionValue> = {};
  for (const spec of to) {
    result[spec.key] = carried(
      spec,
      Object.hasOwn(values, spec.key) ? values[spec.key] : undefined,
      from.find((entry) => entry.key === spec.key),
    );
  }
  let room = MAX_KEPT_OPTIONS - to.length;
  for (const [key, held] of Object.entries(values)) {
    if (room <= 0) break;
    if (to.some((spec) => spec.key === key)) continue;
    const was = from.find((entry) => entry.key === key);
    // A value of an option the old version had is the person's only when it is not the default;
    // one the old version did not have is already one that stayed through that version.
    if (was !== undefined && !isBoardDataKey(key) && sameValue(held, was.default)) continue;
    result[key] = held;
    room--;
  }
  return result;
}
