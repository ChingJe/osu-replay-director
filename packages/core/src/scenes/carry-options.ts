/**
 * What a clip's option values become when the style it is drawn in is replaced by another
 * version of the same style (a style folder was saved again): the values the person changed stay,
 * and the ones they left alone follow the new version's defaults. A new style, chosen from the
 * picker, starts from defaults instead (`setLook`).
 */

import { isKeptKey, keptKeyOf, keptValueOf } from '../styles/kept-options.ts';
import { MAX_OPTIONS, acceptsValue } from '../styles/option-schema.ts';
import type {
  OptionSchema,
  OptionSpec,
  OptionValue,
  OptionValues,
} from '../styles/option-schema.ts';
import { isBoardDataKey } from '../widgets/board-query.ts';

/** Whether `a` and `b` are the same option value. */
function sameValue(a: OptionValue, b: OptionValue): boolean {
  return a === b;
}

/**
 * What a clip holds of an option, the person's way: the value they changed, else what was kept
 * for the option earlier, else nothing (the option is left alone, so it follows the default).
 */
function persons(
  values: OptionValues,
  key: string,
  was: OptionSpec | undefined,
): OptionValue | undefined {
  const own = Object.hasOwn(values, key) ? values[key] : undefined;
  // The old default is a value left alone (or changed back); the data a clip ranks a play by
  // (order, size, mods) is the person's whatever the default is.
  const left =
    own === undefined || (!isBoardDataKey(key) && was !== undefined && sameValue(own, was.default));
  return left ? keptValueOf(values, key) : own;
}

/**
 * The option values of a clip drawn in the new version of its style: `values` is what the clip
 * holds, `from` and `to` the options of the version it was drawn in and of the one it comes to.
 *
 * The values the person changed stay when the new version accepts them; the ones left alone
 * follow its defaults. A value the new version cannot use (the option is gone, or the value is
 * outside what it accepts) is kept under a reserved key (see `keptKeyOf`) and comes back when a
 * version that accepts it is shown, unless the person changes the option meanwhile: theirs wins.
 * Going to other versions and back therefore gives the values there were. A clip holds at most
 * 32 values, the options of the new version first.
 */
export function carryOptions(
  values: OptionValues,
  from: OptionSchema,
  to: OptionSchema,
): Record<string, OptionValue> {
  const result: Record<string, OptionValue> = {};
  const kept: Record<string, OptionValue> = {};
  const keep = (key: string, value: OptionValue): void => {
    const at = keptKeyOf(key);
    if (at !== null) kept[at] = value;
  };
  for (const spec of to) {
    const mine = persons(
      values,
      spec.key,
      from.find((entry) => entry.key === spec.key),
    );
    if (mine === undefined) {
      if (spec.unset !== true) result[spec.key] = spec.default;
    } else if (acceptsValue(spec, mine)) {
      result[spec.key] = mine;
      // A value the person set that is also this version's default looks left alone from now
      // on, so it is kept as theirs too.
      if (spec.unset !== true && sameValue(mine, spec.default)) keep(spec.key, mine);
    } else {
      if (spec.unset !== true) result[spec.key] = spec.default;
      keep(spec.key, mine);
    }
  }
  for (const spec of from) {
    if (to.some((entry) => entry.key === spec.key)) continue;
    const mine = persons(values, spec.key, spec);
    if (mine !== undefined) keep(spec.key, mine);
  }
  // What was kept for options neither version has stays kept (and the other reserved keys).
  for (const [key, value] of Object.entries(values)) {
    if (!isKeptKey(key) || Object.hasOwn(kept, key)) continue;
    const base = key.charAt(5).toLowerCase() + key.slice(6);
    if (to.some((spec) => spec.key === base)) continue;
    kept[key] = value;
  }
  // The stored form holds no more than `MAX_OPTIONS`; one place is left for the box kept beside them.
  let room = MAX_OPTIONS - 1 - to.length;
  for (const [key, value] of Object.entries(kept)) {
    if (room <= 0) break;
    result[key] = value;
    room--;
  }
  return result;
}
