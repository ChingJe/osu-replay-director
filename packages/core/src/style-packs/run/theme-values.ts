/**
 * The names of a component theme as the values a style pack reads (`theme.accent`,
 * `theme.surface`, `theme.body`…), the same for every kind of pack: the HUD's elements and the
 * scenes.
 */

import { isThemeItemEdited } from '../../theme/theme-items.ts';
import type { ComponentTheme } from '../../theme/theme.ts';
import { CLASSIC_THEME, OUTLINE_GROUPS, groupOutline, themeShadow } from '../../theme/theme.ts';
import { colourOfHex, colourOfNumber, mixRgb } from './values.ts';
import type { Colour, ColourRole, Value } from './values.ts';

/** The colour of `#rrggbb` (the theme's colours are always written so), with an opacity. */
export function themeColour(hex: string, alpha = 1): Colour {
  const colour = colourOfHex(hex)!;
  return alpha === 1 ? colour : { ...colour, a: alpha };
}

/** `colour` marked as the theme's `role`, where the theme sets an outline by the role. */
function ofRole(theme: Readonly<ComponentTheme>, colour: Colour, role: ColourRole): Colour {
  return theme.text.outlineGroups === undefined ? colour : { ...colour, role };
}

/** The colour of the theme's `role`, as a name of the theme and as an option holding it. */
export function roleColour(theme: Readonly<ComponentTheme>, role: ColourRole): Colour {
  const hex = role === 'accent' ? theme.accent : theme.colours[role];
  return ofRole(theme, themeColour(hex), role);
}

/** `a` mixed with `b` (`#rrggbb` both), `t` of the way (0–1), each channel rounded. */
function mixHex(a: string, b: string, t: number): number {
  return mixRgb(Number.parseInt(a.slice(1), 16), Number.parseInt(b.slice(1), 16), t);
}

/**
 * The secondary tones of a theme's text and muted colours, as `0xrrggbb`: `soft` between the
 * two (secondary values), `faint` below the muted one (axis ticks, dates). The classic theme
 * keeps the tones its cards were designed with; any other theme mixes them from its two colours.
 */
export function themeTones(theme: Readonly<ComponentTheme>): { soft: number; faint: number } {
  const { text, muted } = theme.colours;
  if (text === CLASSIC_THEME.colours.text && muted === CLASSIC_THEME.colours.muted) {
    return { soft: 0xd5dae4, faint: 0x8e96a7 };
  }
  return { soft: mixHex(text, muted, 0.4), faint: mixHex(muted, '#000000', 0.18) };
}

/**
 * The theme's names as values: colours (the plate's `surface` and `border` with their opacity,
 * as the info packs' plates have them, and the surface without it and its opacity on its own), the
 * two tones between and below the text colours, the three font roles, which stand for the role
 * itself (the drawing resolves a role to the theme's font), and how the theme draws plates,
 * labels and cards.
 */
export function themeValues(theme: Readonly<ComponentTheme>): Map<string, Value> {
  const { colours } = theme;
  const tones = themeTones(theme);
  const values = new Map<string, Value>([
    ['theme.accent', roleColour(theme, 'accent')],
    ['theme.text', roleColour(theme, 'text')],
    ['theme.muted', roleColour(theme, 'muted')],
    ['theme.soft', ofRole(theme, colourOfNumber(tones.soft), 'muted')],
    ['theme.faint', ofRole(theme, colourOfNumber(tones.faint), 'muted')],
    ['theme.surface', themeColour(colours.surface, colours.surfaceAlpha)],
    ['theme.surfaceSolid', themeColour(colours.surface)],
    ['theme.surfaceAlpha', colours.surfaceAlpha],
    ['theme.border', themeColour(colours.border, colours.borderAlpha)],
    ['theme.judgement.great', themeColour(colours.judgement.great)],
    ['theme.judgement.ok', themeColour(colours.judgement.ok)],
    ['theme.judgement.meh', themeColour(colours.judgement.meh)],
    ['theme.judgement.miss', themeColour(colours.judgement.miss)],
    ['theme.edited.text', isThemeItemEdited(theme, 'text')],
    ['theme.edited.muted', isThemeItemEdited(theme, 'muted')],
    ['theme.edited.judgement.miss', isThemeItemEdited(theme, 'judgement.miss')],
    ['theme.plate', theme.plate],
    ['theme.shadow', theme.text.shadow],
    ['theme.letterSpacing', theme.text.letterSpacing],
    ['theme.uppercase', theme.text.uppercaseLabels],
    ['theme.card.plate', theme.card.plate],
    ['theme.card.radius', theme.card.radius],
    ['theme.display', 'display'],
    ['theme.body', 'body'],
    ['theme.numbers', 'numbers'],
    ['theme.displayFont', theme.fonts.display],
    ['theme.bodyFont', theme.fonts.body],
    ['theme.numbersFont', theme.fonts.numbers],
  ]);
  // Read by the program alone, and only where the theme sets them: see `theme-outline.ts`.
  const { outline, outlineColour } = theme.text;
  if (outline !== undefined) values.set('theme.outline', outline);
  if (outlineColour !== undefined) {
    values.set('theme.outlineColour', themeColour(outlineColour));
  }
  for (const group of OUTLINE_GROUPS) {
    const { width, colour } = groupOutline(theme, group);
    if (width !== undefined) values.set(`theme.outline.${group}`, width);
    if (colour !== undefined) values.set(`theme.outlineColour.${group}`, themeColour(colour));
  }
  const shadow = themeShadow(theme);
  if (shadow !== null) {
    values.set('theme.textShadow.distance', shadow.distance);
    values.set('theme.textShadow.blur', shadow.blur);
    values.set('theme.textShadow.angle', shadow.angle);
    values.set('theme.textShadow.colour', themeColour(shadow.colour, shadow.opacity));
  }
  return values;
}
