import { themeValues as themeValuesOf } from '../src/style-packs/run/theme-values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';

/** The theme's names as the renderer gives them to a pack. */
export function themeValues(theme: Readonly<ComponentTheme>): Record<string, Value> {
  return Object.fromEntries(themeValuesOf(theme));
}

export const CLASSIC = themeValues(CLASSIC_THEME);
export const DIRECTOR = themeValues(DIRECTOR_THEME);

export const byId = <T extends { id: string | null }>(
  nodes: readonly T[],
  id: string,
): T | undefined => nodes.find((node) => node.id === id);
