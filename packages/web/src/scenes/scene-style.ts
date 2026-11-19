/**
 * The look the scenes share, taken from the video's component theme: its colours (text, muted,
 * accent, the judgements' and the failure red), the cards' plate, corner radius and edge, its
 * fonts by role and how labels and shadows look. The grade, mod and star colours are fixed (the
 * mod badges are our own design, coloured by kind; not the official icons).
 */

import { Container, Graphics, Text } from 'pixi.js';
import type { TextStyleFontWeight, Texture } from 'pixi.js';
import { CLASSIC_THEME, clampUnit } from '@ord/core';
import type { ComponentTheme, SceneData, SceneTextStyle } from '@ord/core';
import { videoFontFamily } from '../render/hud/font.ts';
import { mixColour } from '../render/hud/colour-mix.ts';
import { colourOf, widgetColours } from '../render/hud/widget.ts';
import { starColor } from '../render/star-colors.ts';
import { easeOut } from './scene-timing.ts';

/** What the scenes take from a component theme, as Pixi numbers and font lists. */
export interface ScenePalette {
  readonly accent: number;
  readonly text: number;
  readonly muted: number;
  /** Between the text and the muted colour: secondary values (the top plays' combo, accuracy). */
  readonly soft: number;
  /** Fainter than muted: axis ticks, the top plays' dates. */
  readonly faint: number;
  /** The failure colour (FAILED, the progress of a failed play): the theme's miss colour. */
  readonly failed: number;
  readonly judgement: {
    readonly 300: number;
    readonly 100: number;
    readonly 50: number;
    readonly miss: number;
  };
  /** The cards' plate, its opacity, its edge and the edge's opacity. */
  readonly surface: number;
  readonly surfaceAlpha: number;
  readonly border: number;
  readonly borderAlpha: number;
  readonly cardPlate: ComponentTheme['card']['plate'];
  /** The largest corner radius of cards and tiles, reference pixels. */
  readonly radius: number;
  /** The font list of each text font role. */
  readonly fonts: Readonly<Record<SceneTextStyle['font'], string[]>>;
  /** The strength (0–1) of the soft shadow under text. */
  readonly textShadow: number;
  /** Extra space between the letters of labels, in ems, and whether labels are in capitals. */
  readonly letterSpacing: number;
  readonly uppercaseLabels: boolean;
}

/** A theme font's list, each family once (Inter stands in for the others). */
function fontList(id: ComponentTheme['fonts']['body']): string[] {
  return [...new Set(videoFontFamily(id))];
}

/**
 * The secondary tones of a theme's text and muted colours. The classic theme keeps the tones its
 * scenes were designed with; any other mixes them from its two colours.
 */
function tones(theme: Readonly<ComponentTheme>): { soft: number; faint: number } {
  const { text, muted } = theme.colours;
  if (text === CLASSIC_THEME.colours.text && muted === CLASSIC_THEME.colours.muted) {
    return { soft: 0xd5dae4, faint: 0x8e96a7 };
  }
  const mutedColour = colourOf(muted);
  return {
    soft: mixColour(colourOf(text), mutedColour, 0.4),
    faint: mixColour(mutedColour, 0x000000, 0.18),
  };
}

/** The scenes' look of `theme`. */
export function scenePalette(theme: Readonly<ComponentTheme>): ScenePalette {
  const { colours } = theme;
  const judgement = widgetColours(theme).judgement;
  return {
    accent: colourOf(theme.accent),
    text: colourOf(colours.text),
    muted: colourOf(colours.muted),
    ...tones(theme),
    failed: judgement.miss,
    judgement,
    surface: colourOf(colours.surface),
    surfaceAlpha: colours.surfaceAlpha,
    border: colourOf(colours.border),
    borderAlpha: colours.borderAlpha,
    cardPlate: theme.card.plate,
    radius: theme.card.radius,
    fonts: {
      display: fontList(theme.fonts.display),
      body: fontList(theme.fonts.body),
      numbers: fontList(theme.fonts.numbers),
    },
    textShadow: theme.text.shadow,
    letterSpacing: theme.text.letterSpacing,
    uppercaseLabels: theme.text.uppercaseLabels,
  };
}

/** `#rrggbb` as a number; the fallback for anything else. */
export function parseColour(hex: string, fallback: number): number {
  return /^#[0-9a-f]{6}$/i.test(hex) ? Number.parseInt(hex.slice(1), 16) : fallback;
}

/** What the colours of text styles depend on: the theme and the play. */
export interface StylePalette {
  readonly palette: ScenePalette;
  readonly data: SceneData;
}

/**
 * The colour of a text style (`judgement` is the failure red, `stars` the star rating's, or the
 * text colour while the rating is not known).
 */
export function styleColour(colour: SceneTextStyle['colour'], context: StylePalette): number {
  const { palette } = context;
  switch (colour) {
    case 'text':
      return palette.text;
    case 'muted':
      return palette.muted;
    case 'accent':
      return palette.accent;
    case 'judgement':
      return palette.failed;
    case 'stars': {
      const stars = context.data.beatmap.stars;
      return stars === null ? palette.text : parseColour(starColor(stars), palette.text);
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
  /** A label (a caption of a value): in the theme's capitals and letter spacing. */
  caption?: boolean;
}

/** A line of scene text in the theme's fonts (anchored at its top left; callers place it). */
export function sceneLabel(
  content: string,
  options: SceneTextOptions,
  palette: ScenePalette,
): Text {
  const glow = options.glow;
  const caption = options.caption === true;
  const spacing = (options.letterSpacing ?? 0) + (caption ? palette.letterSpacing : 0);
  const shadow = glow === undefined && palette.textShadow > 0;
  return new Text({
    text: caption && palette.uppercaseLabels ? content.toUpperCase() : content,
    style: {
      fontFamily: palette.fonts[options.font ?? 'body'],
      fontSize: options.size,
      fontWeight: String(options.weight ?? 400) as TextStyleFontWeight,
      fontStyle: options.italic ? 'italic' : 'normal',
      fill: options.fill,
      letterSpacing: spacing * options.size,
      // Room around the letters for the shadow or glow, which would otherwise be cut off.
      padding: glow === null ? 0 : glow === undefined ? 12 : 48,
      dropShadow:
        glow === null || (glow === undefined && !shadow)
          ? false
          : glow === undefined
            ? {
                color: 0x000000,
                alpha: palette.textShadow,
                blur: 8,
                distance: 2,
                angle: Math.PI / 2,
              }
            : { color: glow, alpha: 0.45, blur: 30, distance: 0, angle: 0 },
    },
  });
}

/** A text element's style as label options. */
export function labelOptions(style: SceneTextStyle, context: StylePalette): SceneTextOptions {
  return {
    size: style.size,
    weight: style.weight,
    fill: styleColour(style.colour, context),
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

/**
 * A card's plate in the theme's look (filled with an edge, only the edge, or nothing), or with
 * `accent` a panel tinted with it, whatever the plate.
 */
export function drawPanel(
  graphics: Graphics,
  width: number,
  height: number,
  accent: number | null,
  palette: ScenePalette,
): Graphics {
  const radius = Math.min(palette.radius, height / 4);
  graphics.clear();
  if (accent !== null) {
    return graphics
      .roundRect(0, 0, width, height, radius)
      .fill({ color: accent, alpha: 0.14 })
      .stroke({ width: 1.5, color: accent, alpha: 0.45, alignment: 1 });
  }
  if (palette.cardPlate === 'none') return graphics;
  graphics.roundRect(0, 0, width, height, radius);
  if (palette.cardPlate === 'solid') {
    graphics.fill({ color: palette.surface, alpha: palette.surfaceAlpha });
  }
  return graphics.stroke({
    width: 1.5,
    color: palette.border,
    alpha: palette.borderAlpha,
    alignment: 1,
  });
}

/** How strongly the tiles inside a card (a statistic, a chart) stand out from it. */
const TILE_ALPHA = 0.05;

/** A tile inside a card, with corners no rounder than the theme's cards. */
export function drawTile(
  width: number,
  height: number,
  palette: ScenePalette,
  radius = 18,
): Graphics {
  return new Graphics()
    .roundRect(0, 0, width, height, Math.min(radius, palette.radius))
    .fill({ color: 0xffffff, alpha: TILE_ALPHA });
}

/** The judgements in order, with their names and the keys of their counts and colours. */
export const JUDGEMENTS = [
  { name: '300', key: 'count300', colour: 300 },
  { name: '100', key: 'count100', colour: 100 },
  { name: '50', key: 'count50', colour: 50 },
  { name: 'Miss', key: 'countMiss', colour: 'miss' },
] as const;

/** The dark text on the mod badges. */
const BADGE_TEXT = 0x141821;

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
  palette: ScenePalette,
): Container {
  const row = new Container();
  const gap = height * 0.25;
  let x = 0;
  for (const acronym of acronyms) {
    const none = acronym === 'NM';
    const label = sceneLabel(
      acronym,
      {
        size: fontSize,
        weight: 800,
        fill: none ? 0xb4bccb : BADGE_TEXT,
        letterSpacing: 0.04,
        glow: null,
      },
      palette,
    );
    const width = Math.max(height * 1.7, label.width + height * 0.6);
    const badge = new Graphics()
      .roundRect(x, 0, width, height, Math.min(height * 0.25, palette.radius))
      .fill(modColour(acronym));
    label.anchor.set(0.5);
    label.position.set(x + width / 2, height / 2);
    row.addChild(badge, label);
    x += width + gap;
  }
  return row;
}
