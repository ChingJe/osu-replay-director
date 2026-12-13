/**
 * What an entry of `layout.json` says about its theme: only what it changes of the shared one.
 * {@link mergeTheme} lays that over the shared theme; {@link themeOverride} is the other way, the
 * smallest override that makes one theme of another.
 */

import { copyData, isPlainObject } from '../field-checks.ts';
import { sameData } from '../layout-presets/same-data.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ThemeOverride } from './layout-file.ts';

function merged(base: unknown, override: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(override)) return copyData(override);
  const result: Record<string, unknown> = { ...copyData(base) };
  for (const [key, value] of Object.entries(override)) {
    result[key] = key in base ? merged(base[key], value) : copyData(value);
  }
  return result;
}

/** `shared` with `override` laid over it (a copy; `shared` itself when there is no override). */
export function mergeTheme(
  shared: Readonly<ComponentTheme>,
  override: ThemeOverride | undefined,
): ComponentTheme {
  if (override === undefined) return copyData(shared) as ComponentTheme;
  return merged(shared, override) as ComponentTheme;
}

function difference(base: unknown, other: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(other))
    return sameData(base, other) ? undefined : other;
  const changes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(other)) {
    const change = difference(base[key], value);
    if (change !== undefined) changes[key] = change;
  }
  return Object.keys(changes).length === 0 ? undefined : changes;
}

/** What `theme` changes of `shared`; null when it changes nothing. */
export function themeOverride(
  shared: Readonly<ComponentTheme>,
  theme: Readonly<ComponentTheme>,
): ThemeOverride | null {
  const changes = difference(shared, theme);
  return changes === undefined ? null : (copyData(changes) as ThemeOverride);
}
