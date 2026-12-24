/**
 * What of an item is remembered: not what equals its default, so that a field a later version adds,
 * and fills in at reading, changes no digest.
 */

import { isPlainObject } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import { addedValues } from '../stored-looks/added-options.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { baseThemeOf } from '../theme/theme-items.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';

/** `value` without the fields, at any depth, that are as in `usual`. */
export function beyondDefaults(value: object, usual: object): Record<string, unknown> {
  const defaults = usual as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, field]: [string, unknown]) => {
      const was = defaults[key];
      if (sameData(field, was)) return [];
      if (!isPlainObject(field) || !isPlainObject(was)) return [[key, field]];
      const own = beyondDefaults(field, was);
      return Object.keys(own).length === 0 ? [] : [[key, own]];
    }),
  );
}

/** An option's default is what reading gives a stored look that lacks it. */
export function ownOptions(
  options: Readonly<Record<string, unknown>>,
  styleId: string,
  styles: StyleRegistry,
): Record<string, unknown> {
  const style = styles.get(styleId);
  const usual = style === undefined ? {} : resolveStoredOptions(style, addedValues(style)).values;
  return beyondDefaults(options, usual);
}

/** A theme field's default is that of the built-in theme it started from. */
export function ownTheme(theme: Readonly<ComponentTheme>): Record<string, unknown> {
  const usual = baseThemeOf(theme) ?? CLASSIC_THEME;
  return { ...beyondDefaults(theme, usual), baseId: theme.baseId };
}
