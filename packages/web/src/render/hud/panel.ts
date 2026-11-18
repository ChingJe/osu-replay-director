/**
 * The building blocks of the flat overlay styles (the small texts, the info boxes, the key
 * trail, the leaderboard rows and cards, the strain area, the map info bar): everything they take
 * from the component theme (its colours, plate, fonts and label style), thin-ruled plates, the
 * corner marks that frame what is live, and their two kinds of text: numbers in the theme's
 * numbers font and small labels in its body font.
 *
 * Like every widget they draw at their natural size in reference pixels (see `widget.ts`).
 */

import { Text } from 'pixi.js';
import type { ComponentTheme, OptionValue } from '@ord/core';
import type { Graphics, TextStyleFontWeight } from 'pixi.js';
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

/** The corner radius of plates: barely rounded. */
export const PLATE_RADIUS = 3;

/**
 * A plate of the theme in the box: its surface with a one-pixel rule (`solid`), the rule alone
 * (`outline`) or nothing (`none`). `fill` replaces the surface's colour.
 */
export function drawPlate(
  graphics: Graphics,
  box: { x: number; y: number; width: number; height: number },
  look: PanelLook,
  fill: number = look.surface,
): Graphics {
  if (look.plate === 'none') return graphics;
  const { x, y, width, height } = box;
  graphics.roundRect(x + 0.5, y + 0.5, width - 1, height - 1, PLATE_RADIUS);
  if (look.plate === 'solid') graphics.fill({ color: fill, alpha: look.surfaceAlpha });
  return graphics.stroke({ color: look.border, alpha: look.borderAlpha, width: 1 });
}

/** Corner marks around the box: at each corner two strokes `length` long, `stroke` thick. */
export function drawCorners(
  graphics: Graphics,
  box: { x: number; y: number; width: number; height: number },
  length: number,
  stroke: number,
  colour: number,
): Graphics {
  const { x, y, width, height } = box;
  const right = x + width;
  const bottom = y + height;
  for (const [cx, sx] of [
    [x, 1],
    [right, -1],
  ] as const) {
    for (const [cy, sy] of [
      [y, 1],
      [bottom, -1],
    ] as const) {
      const left = sx > 0 ? cx : cx - length;
      const top = sy > 0 ? cy : cy - length;
      graphics.rect(left, sy > 0 ? cy : cy - stroke, length, stroke);
      graphics.rect(sx > 0 ? cx : cx - stroke, top, stroke, length);
    }
  }
  return graphics.fill(colour);
}

export interface PanelTextOptions {
  readonly size: number;
  readonly fill?: number;
  readonly weight?: TextStyleFontWeight;
  /** 0 left / top, 1 right / bottom. Default: left, middle. */
  readonly anchorX?: number;
  readonly anchorY?: number;
  /** Whether the text stands on its own (not on a plate): it takes the theme's shadow. */
  readonly free?: boolean;
}

function panelText(look: PanelLook, family: string[], options: PanelTextOptions, spacing: number) {
  const shadow = options.free === true && look.shadow > 0;
  const text = new Text({
    text: '',
    style: {
      fontFamily: family,
      fontSize: options.size,
      fontWeight: options.weight ?? '600',
      fill: options.fill ?? look.text,
      letterSpacing: spacing,
      dropShadow: shadow
        ? {
            color: 0x000000,
            alpha: Math.min(1, look.shadow * 2),
            blur: 4,
            distance: 1,
            angle: Math.PI / 2,
          }
        : false,
    },
  });
  text.anchor.set(options.anchorX ?? 0, options.anchorY ?? 0.5);
  return text;
}

/** A number (or a name) in the theme's numbers font. */
export function numberText(look: PanelLook, options: PanelTextOptions): Text {
  return panelText(look, look.numbers, options, 0);
}

/** A small label in the theme's body font and label style; `content` is set once. */
export function labelText(look: PanelLook, content: string, options: PanelTextOptions): Text {
  const text = panelText(
    look,
    look.body,
    { weight: '600', fill: look.muted, ...options },
    options.size * look.letterSpacing,
  );
  text.text = labelCase(look, content);
  return text;
}

/** A label's text as the theme writes labels. */
export function labelCase(look: PanelLook, content: string): string {
  return look.uppercase ? content.toUpperCase() : content;
}

/** The muted tones a stand-in profile picture is drawn in. */
const PLACEHOLDER_TONES = [
  0x4f6a8a, 0x5a7a62, 0x76608a, 0x8a5a68, 0x5a8580, 0x8a845a, 0x8a6a4f,
] as const;

/**
 * The tone of a player's stand-in profile picture (the overlays draw no pictures fetched from the
 * website): always the same for the same name.
 */
export function placeholderTone(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  return PLACEHOLDER_TONES[(hash >>> 0) % PLACEHOLDER_TONES.length]!;
}

/** The letter on a stand-in profile picture: the name's first character, in capitals; `?` without a name. */
export function initialOf(name: string): string {
  const first = [...name.trim()][0];
  return first === undefined ? '?' : first.toUpperCase();
}

/** A widget's whole box from its top left corner. */
export function boxOf(size: { readonly width: number; readonly height: number }): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  return { x: 0, y: 0, width: size.width, height: size.height };
}
