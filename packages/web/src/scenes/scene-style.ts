/**
 * The look the scenes share: the widgets' fonts and colours, the cards' glass panels, the grade
 * and mod colours (the mod badges are our own design, coloured by kind; not the official icons).
 */

import { Container, Graphics, Text } from 'pixi.js';
import type { TextStyleFontWeight, Texture } from 'pixi.js';
import type { ReplayRank, SceneData, SceneTextStyle } from '@ord/core';
import { HUD_FONT_FAMILY } from '../render/hud/font.ts';
import { JUDGEMENT_COLOURS } from '../render/hud/widget.ts';
import { starColor } from '../render/star-colors.ts';
import { clampUnit, easeOut } from './scene-timing.ts';

export const SCENE_COLOURS = {
  text: 0xf3f5f9,
  muted: 0xa9b1c2,
  /** The glass of the cards and its edge. */
  panel: 0x14171f,
  panelAlpha: 0.62,
  edgeAlpha: 0.1,
  /** The tiles inside a card (statistics, charts). */
  tileAlpha: 0.05,
  /** The failure colour (FAILED, the progress of a failed play). */
  failed: JUDGEMENT_COLOURS.miss,
  /** The dark text on the mod badges. */
  badgeText: 0x141821,
} as const;

/** The display font for titles (falls back to Inter where it is not loaded). */
export const SCENE_DISPLAY_FONT = 'Outfit';

/** The font families of each text font; `mono` is the system's (none is shipped). */
const FAMILIES: Readonly<Record<SceneTextStyle['font'], string[]>> = {
  display: [SCENE_DISPLAY_FONT, HUD_FONT_FAMILY, 'sans-serif'],
  body: [HUD_FONT_FAMILY, 'sans-serif'],
  mono: ['JetBrains Mono', 'Cascadia Mono', 'Consolas', 'monospace'],
};

/** `#rrggbb` as a number; the fallback for anything else. */
export function parseColour(hex: string, fallback: number): number {
  return /^#[0-9a-f]{6}$/i.test(hex) ? Number.parseInt(hex.slice(1), 16) : fallback;
}

/** What the colours of text styles depend on: the scene style's accent and the play. */
export interface StylePalette {
  accent: number;
  data: SceneData;
}

/**
 * The colour of a text style (`accent` is the scene style's, `judgement` the failure red, `stars`
 * the star rating's, or the text colour while the rating is not known).
 */
export function styleColour(colour: SceneTextStyle['colour'], palette: StylePalette): number {
  switch (colour) {
    case 'text':
      return SCENE_COLOURS.text;
    case 'muted':
      return SCENE_COLOURS.muted;
    case 'accent':
      return palette.accent;
    case 'judgement':
      return SCENE_COLOURS.failed;
    case 'stars': {
      const stars = palette.data.beatmap.stars;
      return stars === null
        ? SCENE_COLOURS.text
        : parseColour(starColor(stars), SCENE_COLOURS.text);
    }
  }
}

export interface SceneTextOptions {
  size: number;
  weight?: SceneTextStyle['weight'] | 900;
  fill: number;
  font?: SceneTextStyle['font'];
  italic?: boolean;
  /** Extra space after each letter, in ems. */
  letterSpacing?: number;
  /** A coloured glow instead of the soft shadow; none with `null`. */
  glow?: number | null;
}

/** A line of scene text (anchored at its top left; callers place it). */
export function sceneLabel(content: string, options: SceneTextOptions): Text {
  const glow = options.glow;
  return new Text({
    text: content,
    style: {
      fontFamily: FAMILIES[options.font ?? 'body'],
      fontSize: options.size,
      fontWeight: String(options.weight ?? 400) as TextStyleFontWeight,
      fontStyle: options.italic ? 'italic' : 'normal',
      fill: options.fill,
      letterSpacing: (options.letterSpacing ?? 0) * options.size,
      // Room around the letters for the shadow or glow, which would otherwise be cut off.
      padding: glow === null ? 0 : glow === undefined ? 12 : 48,
      dropShadow:
        glow === null
          ? false
          : glow === undefined
            ? { color: 0x000000, alpha: 0.35, blur: 8, distance: 2, angle: Math.PI / 2 }
            : { color: glow, alpha: 0.45, blur: 30, distance: 0, angle: 0 },
    },
  });
}

/** A text element's style as label options. */
export function labelOptions(style: SceneTextStyle, palette: StylePalette): SceneTextOptions {
  return {
    size: style.size,
    weight: style.weight,
    fill: styleColour(style.colour, palette),
    font: style.font,
  };
}

/** Puts `text` in a box of `width` by its alignment (`y` is its top). */
export function placeText(
  text: Text,
  align: SceneTextStyle['align'],
  x: number,
  y: number,
  width: number,
): void {
  const anchor = align === 'left' ? 0 : align === 'center' ? 0.5 : 1;
  text.anchor.set(anchor, 0);
  text.position.set(x + width * anchor, y);
}

/** Shrinks `text` so that it is at most `width` wide (long titles, names). */
export function fitWidth(text: Text, width: number): void {
  text.scale.set(1);
  const natural = text.width;
  if (natural > width && natural > 0) text.scale.set(width / natural);
}

/** A card's glass panel (or, with `accent`, a panel tinted with it). */
export function drawPanel(
  graphics: Graphics,
  width: number,
  height: number,
  accent: number | null,
): Graphics {
  const radius = Math.min(32, height / 4);
  graphics.clear().roundRect(0, 0, width, height, radius);
  if (accent === null)
    graphics
      .fill({ color: SCENE_COLOURS.panel, alpha: SCENE_COLOURS.panelAlpha })
      .stroke({ width: 1.5, color: 0xffffff, alpha: SCENE_COLOURS.edgeAlpha, alignment: 1 });
  else
    graphics
      .fill({ color: accent, alpha: 0.14 })
      .stroke({ width: 1.5, color: accent, alpha: 0.45, alignment: 1 });
  return graphics;
}

/** A tile inside a card (a statistic, a chart). */
export function drawTile(width: number, height: number, radius = 18): Graphics {
  return new Graphics()
    .roundRect(0, 0, width, height, radius)
    .fill({ color: 0xffffff, alpha: SCENE_COLOURS.tileAlpha });
}

/** The grades' colours: gold SS and S, silver with HD or FL, then A to D, and F in red. */
const GRADE_COLOURS: Readonly<Record<ReplayRank, number>> = {
  XH: 0xd5dbe6,
  X: 0xffe08a,
  SH: 0xd5dbe6,
  S: 0xf2c94c,
  A: 0x5fd38a,
  B: 0x5aa9f2,
  C: 0xb783f5,
  D: 0xef5f6f,
  F: SCENE_COLOURS.failed,
};

export function gradeColour(grade: ReplayRank): number {
  return GRADE_COLOURS[grade];
}

/** The mod badges' colours by kind. */
const MOD_COLOURS: readonly (readonly [readonly string[], number])[] = [
  [['HD', 'FL', 'FI', 'BL'], 0xffd36e],
  [['HR', 'SD', 'PF'], 0xff8a7a],
  [['DT', 'NC', 'DA'], 0xc79bff],
  [['EZ', 'NF', 'HT', 'DC'], 0x8fe3a5],
  [['RX', 'AP', 'AT', 'SO', 'CN'], 0x7cc4ff],
];

/** The badge colour of a mod; grey for the ones without a kind, and for NM. */
export function modColour(acronym: string): number {
  for (const [acronyms, colour] of MOD_COLOURS) if (acronyms.includes(acronym)) return colour;
  return acronym === 'NM' ? 0x3a4150 : 0xb4bccb;
}

/** A colour from a name, for a picture-less avatar's background. */
export function nameColour(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const hue = hash % 360;
  return hslToNumber(hue, 0.5, 0.42);
}

function hslToNumber(hue: number, saturation: number, lightness: number): number {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60
      ? [chroma, x, 0]
      : hue < 120
        ? [x, chroma, 0]
        : hue < 180
          ? [0, chroma, x]
          : hue < 240
            ? [0, x, chroma]
            : hue < 300
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const channel = (value: number): number => Math.round((value + m) * 255);
  return (channel(r) << 16) | (channel(g) << 8) | channel(b);
}

/** What every element can draw from. */
export interface ElementContext extends StylePalette {
  /** The player's picture, when there is one. */
  avatar: Texture | null;
}

export interface ElementView {
  readonly display: Container;
  /** The element animates its own appearance; the scene view does not fade or move it. */
  readonly ownMotion?: boolean;
  /**
   * Shows the element `progress` (0–1, linear) through its appearance, `elapsed` template ms
   * after its delay (negative before).
   */
  update(progress: number, elapsed: number): void;
}

/** How a bar fills once its element has appeared: from 100 ms after its delay, over 700 ms. */
export function barFill(elapsed: number, delay = 100): number {
  return easeOut(clampUnit((elapsed - delay) / 700));
}

/** Mod badges in a row, `height` tall, coloured by kind (a grey `NM` for none). */
export function drawModBadges(
  acronyms: readonly string[],
  height: number,
  fontSize: number,
): Container {
  const row = new Container();
  const gap = height * 0.25;
  let x = 0;
  for (const acronym of acronyms) {
    const none = acronym === 'NM';
    const label = sceneLabel(acronym, {
      size: fontSize,
      weight: 800,
      fill: none ? 0xb4bccb : SCENE_COLOURS.badgeText,
      letterSpacing: 0.04,
      glow: null,
    });
    const width = Math.max(height * 1.7, label.width + height * 0.6);
    const badge = new Graphics()
      .roundRect(x, 0, width, height, height * 0.25)
      .fill(modColour(acronym));
    label.anchor.set(0.5);
    label.position.set(x + width / 2, height / 2);
    row.addChild(badge, label);
    x += width + gap;
  }
  return row;
}
