/**
 * Option values a clip keeps for a style it is not drawn in now. When another version of a style
 * has no use for a value the person set (the option is gone, or its range no longer holds the
 * value), the clip draws the new version's default, and the value waits under a reserved key
 * until a version that accepts it is shown again. A reserved key is never an option of a style:
 * nothing draws it, the inspector does not list it, a layout preset does not count it, and it
 * is dropped silently when the options are made whole (see `resolveOptions`).
 */

import type { OptionValue, OptionValues } from './option-schema.ts';

const PREFIX = 'zKept';
const KEPT_KEY = /^zKept[A-Z0-9][a-zA-Z0-9]*$/;
/** The most characters an option key has (see `OPTION_KEY`). */
const MAX_KEY = 32;

/** The key that holds a clip's box of an earlier style (see `keptBoxOf`); not the key of any option. */
export const KEPT_BOX_KEY = `${PREFIX}0`;

/** Whether `key` is one of the reserved keys. */
export function isKeptKey(key: string): boolean {
  return KEPT_KEY.test(key);
}

/** The reserved key that holds the value of the option `key`; null when it would be no option key. */
export function keptKeyOf(key: string): string | null {
  const made = `${PREFIX}${key.charAt(0).toUpperCase()}${key.slice(1)}`;
  return made.length <= MAX_KEY && isKeptKey(made) ? made : null;
}

/** The value kept for the option `key`, when there is one. */
export function keptValueOf(values: OptionValues, key: string): OptionValue | undefined {
  const at = keptKeyOf(key);
  return at !== null && Object.hasOwn(values, at) ? values[at] : undefined;
}

/**
 * `values` with the option `key` set to `value` by the person: what was kept for that option
 * earlier is not theirs any more. What is kept for the others stays.
 */
export function withOption(
  values: OptionValues,
  key: string,
  value: OptionValue,
): Record<string, OptionValue> {
  const made = { ...values, [key]: value };
  const at = keptKeyOf(key);
  if (at !== null && at !== key) delete made[at];
  return made;
}

/** `values` without the option `key`, nor what was kept for it. */
export function withoutOption(values: OptionValues, key: string): Record<string, OptionValue> {
  const made = { ...values };
  delete made[key];
  const at = keptKeyOf(key);
  if (at !== null) delete made[at];
  return made;
}

/** Only what `values` keeps under reserved keys. */
export function keptOf(values: OptionValues): Record<string, OptionValue> {
  return Object.fromEntries(Object.entries(values).filter(([key]) => isKeptKey(key)));
}

/** `values` without the reserved keys (what is compared, saved in a layout preset or shown). */
export function withoutKept<T>(values: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !isKeptKey(key)));
}
