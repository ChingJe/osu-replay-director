/**
 * What the outline items of a theme stand at where the theme does not set them: what the Inspector
 * shows, and the value that is not stored when it is written.
 */

import type { ComponentTheme } from '../theme/theme.ts';
import type { ThemeItem, ThemeItemValue } from '../theme/theme-items.ts';
import { automaticOutlineColour } from './run/theme-outline.ts';

/**
 * The value the outline item `item` of `theme` has without a field of its own; `own` is the width
 * the style draws itself. A group follows the row of every letter.
 */
export function outlineDefault(
  theme: Readonly<ComponentTheme>,
  own: number,
  item: Readonly<ThemeItem>,
): number | string {
  const { group } = item;
  if (item.kind === 'percent') return group === undefined ? own : (theme.text.outline ?? own);
  const { surface } = theme.colours;
  if (group === undefined) return surface;
  const chosen = theme.text.outlineColour;
  if (chosen !== undefined) return chosen;
  if (group === 'others') return surface;
  const ink = group === 'accent' ? theme.accent : theme.colours[group];
  return automaticOutlineColour(surface, [ink]);
}

/** The value `item` of `theme` shows: its own, else its default. */
export function outlineShown(
  theme: Readonly<ComponentTheme>,
  own: number,
  item: Readonly<ThemeItem>,
): ThemeItemValue {
  let at: unknown = theme;
  for (const key of item.path) at = (at as Record<string, unknown> | undefined)?.[key];
  return (at as ThemeItemValue | undefined) ?? outlineDefault(theme, own, item);
}
