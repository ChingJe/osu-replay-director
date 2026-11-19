import { colourOfHex } from '../src/style-pack/run/values.ts';
import type { Value } from '../src/style-pack/run/values.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';

/** The theme's names as the renderer gives them to a pack. */
export function themeValues(theme: Readonly<ComponentTheme>): Record<string, Value> {
  const colour = (hex: string, alpha = 1): Value => ({ ...colourOfHex(hex)!, a: alpha });
  const { colours } = theme;
  return {
    'theme.accent': colour(theme.accent),
    'theme.text': colour(colours.text),
    'theme.muted': colour(colours.muted),
    'theme.surface': colour(colours.surface, colours.surfaceAlpha),
    'theme.surfaceSolid': colour(colours.surface),
    'theme.surfaceAlpha': colours.surfaceAlpha,
    'theme.border': colour(colours.border, colours.borderAlpha),
    'theme.judgement.great': colour(colours.judgement.great),
    'theme.judgement.ok': colour(colours.judgement.ok),
    'theme.judgement.meh': colour(colours.judgement.meh),
    'theme.judgement.miss': colour(colours.judgement.miss),
    'theme.plate': theme.plate,
    'theme.shadow': theme.text.shadow,
    'theme.letterSpacing': theme.text.letterSpacing,
    'theme.uppercase': theme.text.uppercaseLabels,
    'theme.body': 'body',
    'theme.numbers': 'numbers',
    'theme.display': 'display',
  };
}

export const CLASSIC = themeValues(CLASSIC_THEME);
export const DIRECTOR = themeValues(DIRECTOR_THEME);

export const byId = <T extends { id: string | null }>(
  nodes: readonly T[],
  id: string,
): T | undefined => nodes.find((node) => node.id === id);
