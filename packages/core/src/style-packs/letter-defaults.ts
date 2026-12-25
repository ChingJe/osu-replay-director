/**
 * What the outline and shadow items of a theme stand at where the theme does not set them, which is
 * what is drawn then: what the Inspector shows.
 */

import { THEME_SHADOW_DEFAULTS, groupOutline } from '../theme/theme.ts';
import type { ComponentTheme, OutlineGroup } from '../theme/theme.ts';
import type { ThemeItem, ThemeItemValue } from '../theme/theme-items.ts';
import type { LetterFacts } from './letter-reads.ts';
import { automaticOutlineColour } from './run/theme-outline.ts';

/**
 * What `Text outline` shows for a style with edges under its lines and no letters: they are as wide
 * as the style made them at any width, so a small one draws them as they are, and 0 takes them off.
 */
const LINES_SHARE = 0.02;

/** The colour of the edge of `group`, which has none of its own and no row above to follow. */
function groupColour(
  theme: Readonly<ComponentTheme>,
  { own, drawn }: LetterFacts,
  group: OutlineGroup,
): string {
  const { surface } = theme.colours;
  if (groupOutline(theme, group).width === undefined) return own.groups[group]?.colour ?? surface;
  const edge = drawn[group];
  if (edge !== undefined) return edge.colour;
  if (group === 'others') return surface;
  const ink = group === 'accent' ? theme.accent : theme.colours[group];
  return automaticOutlineColour(surface, [ink]);
}

/** What the rows behind `Text shadow` stand at, whatever the style. */
const SHADOW_DETAILS: Readonly<Record<string, number | string>> = {
  shadowDistance: THEME_SHADOW_DEFAULTS.distance,
  shadowBlur: THEME_SHADOW_DEFAULTS.blur,
  shadowAngle: THEME_SHADOW_DEFAULTS.angle,
  shadowColour: THEME_SHADOW_DEFAULTS.colour,
};

/** The value the optional item `item` of `theme` has without a field of its own. */
export function letterItemDefault(
  theme: Readonly<ComponentTheme>,
  facts: LetterFacts,
  item: Readonly<ThemeItem>,
): number | string {
  if (item.id === 'textShadow') return facts.shadow;
  const detail = SHADOW_DETAILS[item.id];
  if (detail !== undefined) return detail;
  const { group } = item;
  if (item.kind === 'percent') {
    const lines = facts.lineColour === undefined ? 0 : LINES_SHARE;
    if (group === undefined) return facts.own.all?.share ?? lines;
    return theme.text.outline ?? facts.own.groups[group]?.share ?? 0;
  }
  if (group !== undefined) return theme.text.outlineColour ?? groupColour(theme, facts, group);
  const { surface } = theme.colours;
  if (theme.text.outline !== undefined) return surface;
  return facts.own.all?.colour ?? facts.lineColour ?? surface;
}

/** The value `item` of `theme` shows: its own, else its default. */
export function letterItemShown(
  theme: Readonly<ComponentTheme>,
  facts: LetterFacts,
  item: Readonly<ThemeItem>,
): ThemeItemValue {
  let at: unknown = theme;
  for (const key of item.path) at = (at as Record<string, unknown> | undefined)?.[key];
  return (at as ThemeItemValue | undefined) ?? letterItemDefault(theme, facts, item);
}
