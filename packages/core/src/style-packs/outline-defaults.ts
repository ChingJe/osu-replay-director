/**
 * What the outline items of a theme stand at where the theme does not set them, which is what is
 * drawn then: what the Inspector shows.
 */

import { groupOutline } from '../theme/theme.ts';
import type { ComponentTheme, OutlineGroup } from '../theme/theme.ts';
import type { ThemeItem, ThemeItemValue } from '../theme/theme-items.ts';
import type { OutlineFacts } from './outline-reads.ts';
import { automaticOutlineColour } from './run/theme-outline.ts';

/** The colour of the edge of `group`, which has none of its own and no row above to follow. */
function groupColour(
  theme: Readonly<ComponentTheme>,
  { own, drawn }: OutlineFacts,
  group: OutlineGroup,
): string {
  const { surface } = theme.colours;
  if (groupOutline(theme, group).width === undefined) return own.groups[group]?.colour ?? surface;
  const edge = drawn.groups[group];
  if (edge !== undefined) return edge.colour;
  if (group === 'others') return surface;
  const ink = group === 'accent' ? theme.accent : theme.colours[group];
  return automaticOutlineColour(surface, [ink]);
}

/** The value the outline item `item` of `theme` has without a field of its own. */
export function outlineDefault(
  theme: Readonly<ComponentTheme>,
  facts: OutlineFacts,
  item: Readonly<ThemeItem>,
): number | string {
  const { group } = item;
  if (item.kind === 'percent') {
    if (group === undefined) return facts.own.all?.share ?? 0;
    return theme.text.outline ?? facts.own.groups[group]?.share ?? 0;
  }
  if (group !== undefined) return theme.text.outlineColour ?? groupColour(theme, facts, group);
  const edges = theme.text.outline === undefined ? facts.own : facts.drawn;
  return edges.all?.colour ?? theme.colours.surface;
}

/** The value `item` of `theme` shows: its own, else its default. */
export function outlineShown(
  theme: Readonly<ComponentTheme>,
  facts: OutlineFacts,
  item: Readonly<ThemeItem>,
): ThemeItemValue {
  let at: unknown = theme;
  for (const key of item.path) at = (at as Record<string, unknown> | undefined)?.[key];
  return (at as ThemeItemValue | undefined) ?? outlineDefault(theme, facts, item);
}
