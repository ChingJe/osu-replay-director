/**
 * What the drawn (not style-pack) elements take from the component theme: its
 * colours, plate, fonts and label style, thin-ruled plates and small labels in its body font.
 *
 * Like every widget they draw at their natural size in reference pixels (see `widget.ts`).
 */

import type { ComponentTheme, OptionValue } from '@ord/core';
import { videoFontFamily } from './font.ts';
import { colourOf, widgetColours } from './widget.ts';
import type { WidgetColours } from './widget.ts';

/** What the overlay styles take from a theme, as Pixi numbers. */
export interface PanelLook {
  readonly colours: WidgetColours;
  readonly accent: number;
  readonly text: number;
  /** Between the text and the muted colour: secondary values. */
  readonly text2: number;
  readonly muted: number;
  readonly surface: number;
  readonly surfaceAlpha: number;
  readonly border: number;
  readonly borderAlpha: number;
  readonly plate: ComponentTheme['plate'];
  readonly numbers: string[];
  readonly body: string[];
  /** Extra space between the letters of labels, in ems. */
  readonly letterSpacing: number;
  readonly uppercase: boolean;
  /** The text shadow's strength (0–1) of text not on a plate. */
  readonly shadow: number;
}

/** `a` mixed with `b`, `t` of the way (0–1), channel by channel. */
export function mixColour(a: number, b: number, t: number): number {
  let mixed = 0;
  for (const shift of [16, 8, 0]) {
    const from = (a >> shift) & 0xff;
    const to = (b >> shift) & 0xff;
    mixed |= Math.round(from + (to - from) * t) << shift;
  }
  return mixed;
}

export function panelLook(theme: Readonly<ComponentTheme>): PanelLook {
  const text = colourOf(theme.colours.text);
  const muted = colourOf(theme.colours.muted);
  return {
    colours: widgetColours(theme),
    accent: colourOf(theme.accent),
    text,
    text2: mixColour(text, muted, 0.5),
    muted,
    surface: colourOf(theme.colours.surface),
    surfaceAlpha: theme.colours.surfaceAlpha,
    border: colourOf(theme.colours.border),
    borderAlpha: theme.colours.borderAlpha,
    plate: theme.plate,
    numbers: videoFontFamily(theme.fonts.numbers),
    body: videoFontFamily(theme.fonts.body),
    letterSpacing: theme.text.letterSpacing,
    uppercase: theme.text.uppercaseLabels,
    shadow: theme.text.shadow,
  };
}

/** A colour option's value (a role of the theme, or `#rrggbb`) as a Pixi colour. */
export function optionColour(value: OptionValue, look: PanelLook): number {
  if (value === 'accent') return look.accent;
  if (value === 'text') return look.text;
  if (value === 'muted') return look.muted;
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? colourOf(value) : look.text;
}
