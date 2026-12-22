/**
 * Thumbnail text: laid out in its element's width (words wrap; a single line too wide is drawn
 * smaller instead, down to a third of its size, when the element shrinks to fit), then drawn in
 * passes from the back: the plate behind it, its shadow, its glow, its outline and its fill.
 */

import type { TextElement, ThumbnailTextStyle } from '@ord/core';
import { thumbnailFont } from './fonts.ts';
import { hexColourOf, fillPaint, rgba } from './paint.ts';
import type { Box, Canvas2D } from './paint.ts';

/** Lines are this many times the font's size apart. */
const LINE_HEIGHT = 1.12;
/** The smallest a line shrinks to fit, as a share of its size. */
const MIN_FIT = 0.35;
/**
 * The most words of a text laid out (each is measured): more than a thumbnail can show, and few
 * enough that a design of long texts (one from someone else's layout preset) cannot stall the editor.
 */
const MAX_LAID_WORDS = 300;
/** The most characters of a text laid out (its tokens filled in), for the same reason. */
const MAX_LAID_CHARS = 4000;

/** The width of `text` drawn at `size` pixels. */
export type Measure = (text: string, size: number) => number;

export interface TextLayout {
  readonly lines: readonly string[];
  readonly widths: readonly number[];
  /** The size drawn at (smaller than the style's when shrunk to fit). */
  readonly size: number;
  readonly lineHeight: number;
  readonly height: number;
}

/** The size at which `line` is no wider than `width`, down to {@link MIN_FIT} of the style's. */
function fittedSize(
  line: string,
  style: Pick<ThumbnailTextStyle, 'size' | 'tracking'>,
  width: number,
  measure: Measure,
): number {
  const natural = measure(line, style.size);
  if (natural <= width) return style.size;
  const least = style.size * MIN_FIT;
  if (style.tracking <= 0) return Math.max(least, (style.size * width) / natural);
  // The letters shrink with the size, the spacing between them does not: the width at two sizes
  // tells how much of it is letters.
  const narrowest = measure(line, least);
  const lettersPerPixel = (natural - narrowest) / (style.size - least);
  let size = Math.max(least, least + (width - narrowest) / lettersPerPixel);
  // A font's widths are rounded, so the line may still be a hair too wide there.
  while (size > least && measure(line, size) > width) size = Math.max(least, size * 0.995);
  return size;
}

/** `text` (filled in) laid out in `width` for `style`. */
export function layoutText(
  text: string,
  style: Pick<ThumbnailTextStyle, 'size' | 'uppercase' | 'fit' | 'tracking'>,
  width: number,
  measure: Measure,
): TextLayout {
  const cut = text.slice(0, MAX_LAID_CHARS);
  const shown = style.uppercase ? cut.toUpperCase() : cut;
  const size =
    style.fit && !shown.includes('\n') ? fittedSize(shown, style, width, measure) : style.size;
  const lines: string[] = [];
  let words = 0;
  for (const paragraph of shown.split('\n')) {
    if (words >= MAX_LAID_WORDS) break;
    let line = '';
    for (const word of paragraph.split(' ')) {
      if (++words > MAX_LAID_WORDS) break;
      const next = line === '' ? word : `${line} ${word}`;
      if (line !== '' && measure(next, size) > width) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  const lineHeight = size * LINE_HEIGHT;
  return {
    lines,
    widths: lines.map((line) => measure(line, size)),
    size,
    lineHeight,
    height: lines.length * lineHeight,
  };
}

/** How `context` measures text in `style` (its font and letter spacing set for it). */
export function measureWith(context: Canvas2D, style: ThumbnailTextStyle): Measure {
  return (text, size) => {
    context.font = thumbnailFont(style.font, style.weight, size, style.italic);
    context.letterSpacing = `${style.tracking}px`;
    return context.measureText(text).width;
  };
}

/** The box text laid out as `layout` takes in `element`. */
export function textBox(element: Readonly<TextElement>, layout: TextLayout): Box {
  return { x: element.x, y: element.y, w: element.w, h: layout.height };
}

/**
 * Draws `layout` (of `element`'s text) on `context`, whose transform scales reference pixels by
 * `scale` (shadows and glows, which the transform does not scale, are scaled by it).
 */
export function drawText(
  context: Canvas2D,
  element: Readonly<TextElement>,
  layout: TextLayout,
  accent: string,
  scale: number,
): void {
  const { style } = element;
  const left = (index: number): number => {
    const free = element.w - layout.widths[index]!;
    return element.x + (style.align === 'center' ? free / 2 : style.align === 'right' ? free : 0);
  };
  if (style.plate) {
    const starts = layout.widths.map((_, index) => left(index));
    const minX = Math.min(...starts);
    const maxX = Math.max(...starts.map((start, index) => start + layout.widths[index]!));
    const pad = style.platePadding;
    context.fillStyle = rgba(style.plateColour, accent, style.plateAlpha);
    context.beginPath();
    context.roundRect(
      minX - pad,
      element.y - pad * 0.6,
      maxX - minX + pad * 2,
      layout.height + pad * 1.2,
      style.plateRadius,
    );
    context.fill();
  }
  context.font = thumbnailFont(style.font, style.weight, layout.size, style.italic);
  context.letterSpacing = `${style.tracking}px`;
  context.textBaseline = 'top';
  context.textAlign = 'left';
  context.lineJoin = 'round';
  // A gradient down the text starts a little below its top, so that the letters' tops keep the
  // first colour.
  const start = style.fill.kind === 'gradient' && style.fill.direction === 'v' ? 0.15 : 0;
  const paint = fillPaint(
    context,
    style.fill,
    { x: element.x, y: element.y, w: element.w, h: layout.height },
    accent,
    start,
  );
  const each = (draw: (line: string, x: number, y: number) => void): void => {
    layout.lines.forEach((line, index) => {
      draw(line, left(index), element.y + index * layout.lineHeight + layout.size * 0.04);
    });
  };
  const fill = (line: string, x: number, y: number): void => {
    context.fillStyle = paint;
    context.fillText(line, x, y);
  };
  if (style.shadow) {
    context.shadowColor = rgba(style.shadowColour, accent, style.shadowAlpha);
    context.shadowBlur = style.shadowBlur * scale;
    context.shadowOffsetX = 0;
    context.shadowOffsetY = style.shadowDistance * scale;
    each(fill);
  }
  if (style.glow > 0) {
    context.shadowColor = hexColourOf(style.glowColour, accent);
    context.shadowBlur = style.glow * scale;
    context.shadowOffsetX = 0;
    context.shadowOffsetY = 0;
    // Twice, for a glow strong enough to see around thick letters.
    each(fill);
    each(fill);
  }
  context.shadowColor = 'transparent';
  if (style.outline > 0) {
    context.strokeStyle = hexColourOf(style.outlineColour, accent);
    context.lineWidth = style.outline * 2;
    each((line, x, y) => context.strokeText(line, x, y));
  }
  each(fill);
}
