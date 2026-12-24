/**
 * What the freeze failure effect draws: the FAILED stamp (red letters in a red frame, turned
 * slightly) and the line under it that says where the play failed and how much of the beatmap it
 * got through. Text and colours follow the video's component theme.
 */

import { Container, Graphics, Text } from 'pixi.js';
import type { TextStyleFontWeight } from 'pixi.js';
import {
  STYLE_PACK_LIMITS,
  colourNumber,
  colourOfHex,
  failedTexts,
  freezeLineShadow,
  themeOutline,
  themeShadow,
  themeValues,
} from '@ord/core';
import type { ComponentTheme, FrameShadow, SceneData, ThemeShadow } from '@ord/core';
import { videoFontFamily } from '../render/hud/font.ts';
import { pixiColourOf, widgetColours } from '../render/hud/widget.ts';

/** What the stamp takes from a component theme. */
export interface StampPalette {
  /** The failure colour: the theme's miss colour. */
  readonly failed: number;
  readonly text: number;
  /** The font lists of the display and body roles. */
  readonly fonts: Readonly<Record<'display' | 'body', string[]>>;
  /** The soft shadow under the line, where the theme sets no shadow. */
  readonly lineShadow: FrameShadow | null;
  /** The theme's shadow under the letters of the stamp and the line under it; null without one. */
  readonly shadow: ThemeShadow | null;
  /**
   * The theme's outline round the letters of the stamp (`failed`) or of the line under it
   * (`text`), `size` px high; null without one.
   */
  readonly outline: (of: 'failed' | 'text', size: number) => TextOutline | null;
}

export interface TextOutline {
  readonly colour: number;
  readonly alpha: number;
  /** How far it reaches outside the letters, px. */
  readonly width: number;
}

function outlineOf(theme: Readonly<ComponentTheme>): StampPalette['outline'] {
  const values = themeValues(theme);
  const fills = {
    failed: widgetColours(theme).judgement.miss,
    text: pixiColourOf(theme.colours.text),
  };
  return (of, size) => {
    const letters = colourOfHex(`#${fills[of].toString(16).padStart(6, '0')}`)!;
    // The stamp is in a judgement colour, which is no role's.
    const group = of === 'text' ? 'text' : 'others';
    const outline = themeOutline(values, group, [letters], size);
    if (outline === null) return null;
    return { colour: colourNumber(outline.colour), alpha: outline.colour.a, width: outline.width };
  };
}

/** A theme font's list, each family once (Inter stands in for the others). */
function fontList(id: ComponentTheme['fonts']['body']): string[] {
  return [...new Set(videoFontFamily(id))];
}

/** The stamp's look of `theme`. */
export function stampPalette(theme: Readonly<ComponentTheme>): StampPalette {
  return {
    failed: widgetColours(theme).judgement.miss,
    text: pixiColourOf(theme.colours.text),
    fonts: { display: fontList(theme.fonts.display), body: fontList(theme.fonts.body) },
    lineShadow: freezeLineShadow(theme),
    shadow: themeShadow(theme),
    outline: outlineOf(theme),
  };
}

export interface StampData {
  readonly play: Pick<SceneData['play'], 'failed'>;
}

/** The line under the stamp for `data`; null for a play that did not fail. */
export function stampNote(data: StampData | null): string | null {
  if (data === null || data.play.failed === null) return null;
  const { at, share } = failedTexts(data.play.failed);
  return `Failed at ${at} · ${share} of the map`;
}

/** A line of text at the top left of its place, in the theme's fonts (callers place it). */
function line(
  content: string,
  options: {
    size: number;
    weight: number;
    fill: number;
    font: 'display' | 'body';
    letterSpacing?: number;
    glow?: number;
  },
  palette: StampPalette,
): Text {
  const { glow } = options;
  const soft = palette.lineShadow;
  return new Text({
    text: content,
    style: {
      fontFamily: palette.fonts[options.font],
      fontSize: options.size,
      fontWeight: String(options.weight) as TextStyleFontWeight,
      fill: options.fill,
      letterSpacing: (options.letterSpacing ?? 0) * options.size,
      // Room around the letters for the shadow or glow, which would otherwise be cut off.
      padding: glow === undefined ? 12 : 48,
      dropShadow:
        glow === undefined
          ? soft !== null && {
              color: colourNumber(soft.colour),
              // The theme's shadow is a picture of its own; this one still counts in the size of
              // this picture, so that the letters do not move.
              alpha: palette.shadow === null ? soft.colour.a : 0,
              blur: soft.blur,
              distance: Math.hypot(soft.x, soft.y),
              angle: Math.atan2(soft.y, soft.x),
            }
          : { color: glow, alpha: 0.45, blur: 30, distance: 0, angle: 0 },
    },
  });
}

/** Rings the letters of `label`; its measured size before this is the one to lay out by. */
function ring(label: Text, outline: TextOutline | null): void {
  if (outline === null) return;
  const { colour, alpha, width } = outline;
  // Half of a stroke is under the letters' fill.
  label.style.stroke = { color: colour, alpha, width: 2 * width, join: 'round' };
}

/**
 * The theme's shadow of the letters of `label` and of their ring, to be put behind it; null where
 * the theme casts none.
 */
export function stampShadow(label: Text, palette: StampPalette): Text | null {
  const { shadow } = palette;
  if (shadow === null || shadow.opacity <= 0) return null;
  const size = label.style.fontSize as number;
  const distance = shadow.distance * size;
  const blur = Math.min(STYLE_PACK_LIMITS.shadowBlur, shadow.blur * size);
  const style = label.style.clone();
  const hidden = { color: 0x000000, alpha: 0 };
  style.fill = hidden;
  const ringed = label.style.stroke as { width: number } | null;
  if (ringed !== null) style.stroke = { ...hidden, width: ringed.width, join: 'round' };
  style.dropShadow = {
    color: colourNumber(colourOfHex(shadow.colour)!),
    // At full strength, the picture faded to the theme's: the ring's shadow and the fill's then do
    // not double where solid. Soft rims still add a little.
    alpha: 1,
    blur,
    distance,
    angle: (shadow.angle * Math.PI) / 180,
  };
  style.padding = Math.ceil(distance + 2 * blur);
  const under = new Text({ text: label.text, style });
  under.alpha = shadow.opacity;
  under.anchor.copyFrom(label.anchor);
  // PixiJS counts a shadow's distance in the size the anchor is a share of.
  const counted = label.style.dropShadow ? label.style.dropShadow.distance : 0;
  under.position.set(
    label.x + (distance - counted) * label.anchor.x,
    label.y + (distance - counted) * label.anchor.y,
  );
  return under;
}

/** The FAILED stamp: red letters in a red frame, turned slightly, centred in `size`. */
export function drawStamp(
  fontSize: number,
  size: { width: number; height: number },
  palette: StampPalette,
): Container {
  const stamp = new Container();
  const label = line(
    'FAILED',
    {
      size: fontSize,
      weight: 900,
      fill: palette.failed,
      letterSpacing: 0.12,
      font: 'display',
      glow: palette.failed,
    },
    palette,
  );
  label.anchor.set(0.5);
  const width = label.width + fontSize * 0.5;
  const height = fontSize * 1.25;
  const border = Math.max(4, fontSize / 15);
  const frame = new Graphics()
    .roundRect(-width / 2, -height / 2, width, height, fontSize * 0.17)
    .fill({ color: 0x140408, alpha: 0.45 })
    .stroke({ width: border, color: palette.failed, alignment: 0.5 });
  ring(label, palette.outline('failed', fontSize));
  label.x = fontSize * 0.06;
  const under = stampShadow(label, palette);
  stamp.addChild(frame, ...(under === null ? [] : [under]), label);
  stamp.rotation = (-7 * Math.PI) / 180;
  stamp.position.set(size.width / 2, size.height / 2);
  const fit = Math.min(1, (size.width * 0.98) / width, (size.height * 1.3) / height);
  stamp.scale.set(fit);
  const holder = new Container();
  holder.addChild(stamp);
  return holder;
}

/** The line under the stamp, centred on x 0 in a box `width` wide, its middle at `y`. */
export function drawStampNote(
  content: string,
  box: { width: number; y: number },
  palette: StampPalette,
): Text {
  const size = 38;
  const label = line(content, { size, weight: 600, fill: palette.text, font: 'body' }, palette);
  ring(label, palette.outline('text', size));
  label.anchor.set(0.5, 0.5);
  label.position.set(0, box.y);
  return label;
}
