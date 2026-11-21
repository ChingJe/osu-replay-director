/**
 * The names of a component theme as the values a style pack reads (`theme.accent`,
 * `theme.surface`, `theme.body`…), the same for every kind of pack: the HUD's elements and the
 * scenes.
 */

import type { ComponentTheme } from '../../theme/theme.ts';
import { CLASSIC_THEME } from '../../theme/theme.ts';
import { colourOfHex } from './values.ts';
import type { Colour, Value } from './values.ts';

/** The colour of `#rrggbb` (the theme's colours are always written so), with an opacity. */
export function themeColour(hex: string, alpha = 1): Colour {
  const colour = colourOfHex(hex)!;
  return alpha === 1 ? colour : { ...colour, a: alpha };
}

/** `a` mixed with `b`, `t` of the way (0–1), channel by channel, each channel rounded. */
function mixHex(a: string, b: string, t: number): number {
  const from = Number.parseInt(a.slice(1), 16);
  const to = Number.parseInt(b.slice(1), 16);
  let mixed = 0;
  for (const shift of [16, 8, 0]) {
    const start = (from >> shift) & 0xff;
    const end = (to >> shift) & 0xff;
    mixed |= Math.round(start + (end - start) * t) << shift;
  }
  return mixed;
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

/** A `0xrrggbb` number as a colour. */
function numberColour(value: number): Colour {
  return { kind: 'colour', r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff, a: 1 };
}

/**
 * The theme's names as values: colours (the plate's `surface` and `border` with their opacity,
 * as the widgets' plates have them, and the surface without it and its opacity on its own), the
 * two tones between and below the text colours, the three font roles, which stand for the role
 * itself (the drawing resolves a role to the theme's font), and how the theme draws plates,
 * labels and cards.
 */
export function themeValues(theme: Readonly<ComponentTheme>): Map<string, Value> {
  const { colours } = theme;
  const tones = themeTones(theme);
  return new Map<string, Value>([
    ['theme.accent', themeColour(theme.accent)],
    ['theme.text', themeColour(colours.text)],
    ['theme.muted', themeColour(colours.muted)],
    ['theme.soft', numberColour(tones.soft)],
    ['theme.faint', numberColour(tones.faint)],
    ['theme.surface', themeColour(colours.surface, colours.surfaceAlpha)],
    ['theme.surfaceSolid', themeColour(colours.surface)],
    ['theme.surfaceAlpha', colours.surfaceAlpha],
    ['theme.border', themeColour(colours.border, colours.borderAlpha)],
    ['theme.judgement.great', themeColour(colours.judgement.great)],
    ['theme.judgement.ok', themeColour(colours.judgement.ok)],
    ['theme.judgement.meh', themeColour(colours.judgement.meh)],
    ['theme.judgement.miss', themeColour(colours.judgement.miss)],
    ['theme.plate', theme.plate],
    ['theme.shadow', theme.text.shadow],
    ['theme.letterSpacing', theme.text.letterSpacing],
    ['theme.uppercase', theme.text.uppercaseLabels],
    ['theme.card.plate', theme.card.plate],
    ['theme.card.radius', theme.card.radius],
    ['theme.display', 'display'],
    ['theme.body', 'body'],
    ['theme.numbers', 'numbers'],
  ]);
}
