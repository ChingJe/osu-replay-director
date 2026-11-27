/**
 * Where the lines of a text that wraps are in its box: the renderer breaks the text into lines
 * (and measures them); this places them as it draws them, for the editor to pick and frame the
 * text by.
 */

import type { TextAlign, TextLine, TextVAlign } from './frame-types.ts';

/** How far along a box (or a slot, or a block of lines) the point a text is held by is. */
export const ALIGN_SHARE = { left: 0, center: 0.5, right: 1 } as const;

/**
 * How far PixiJS puts the glyphs of a line below the top of their line box: with a line height
 * above the height of the font (`ascent` + `descent`) they sit in the middle of the line, and
 * with one below they start at its top.
 */
export function lineShift(lineHeight: number, ascent: number, descent: number): number {
  return Math.max(0, (lineHeight - (ascent + descent)) / 2);
}

/**
 * The height PixiJS gives a text whose lines are `lineHeight` apart: one line that is at least
 * as high as the font (`ascent` + `descent`), so that a line height below the font's does not
 * shrink it, and the other lines at `lineHeight` each.
 */
export function lineBlock(metrics: {
  readonly lines: readonly number[];
  readonly lineHeight: number;
  readonly ascent: number;
  readonly descent: number;
}): number {
  const font = metrics.ascent + metrics.descent;
  return metrics.lineHeight >= font
    ? metrics.lineHeight * metrics.lines.length
    : font + Math.max(0, metrics.lines.length - 1) * metrics.lineHeight;
}

/**
 * The lines of a text that wraps, placed in its box: the block of lines is as wide as the widest
 * line and sits at the side `align` names, each line inside it at that side too; `valign` puts
 * the block at the top, middle or bottom of the box, or (baseline) the first line's baseline at
 * the box's bottom edge.
 */
export function wrappedLines(
  metrics: {
    readonly lines: readonly number[];
    readonly lineHeight: number;
    readonly ascent: number;
    readonly descent: number;
  },
  align: TextAlign,
  valign: TextVAlign,
  box: { readonly width: number; readonly height: number },
): TextLine[] {
  const widest = Math.max(0, ...metrics.lines);
  const anchor = ALIGN_SHARE[align];
  const left = box.width * anchor - widest * anchor;
  const block = lineBlock(metrics);
  const shift = lineShift(metrics.lineHeight, metrics.ascent, metrics.descent);
  // A line's box is as high as the font when the line height is less, so the lines' boxes bottom
  // out where the text does.
  const lineBox = Math.max(metrics.lineHeight, metrics.ascent + metrics.descent);
  const top =
    valign === 'top'
      ? 0
      : valign === 'middle'
        ? (box.height - block) / 2
        : valign === 'bottom'
          ? box.height - block
          : box.height - metrics.ascent - shift;
  return metrics.lines.map((width, index) => ({
    x: left + (widest - width) * anchor,
    y: top + index * metrics.lineHeight,
    width,
    height: lineBox,
  }));
}

/**
 * The box that holds all of `lines` (the union of their boxes); null for no lines. A gradient
 * colour of a text is spread over it, so that the same gradient fits a text of one line and one
 * of several.
 */
export function lineUnion(lines: readonly TextLine[]): TextLine | null {
  if (lines.length === 0) return null;
  const left = Math.min(...lines.map((line) => line.x));
  const top = Math.min(...lines.map((line) => line.y));
  const right = Math.max(...lines.map((line) => line.x + line.width));
  const bottom = Math.max(...lines.map((line) => line.y + line.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
