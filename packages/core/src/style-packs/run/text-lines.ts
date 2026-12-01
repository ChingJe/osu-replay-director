/**
 * Where the lines of a text that wraps are in its box: the renderer breaks the text into lines
 * (and measures them); this places them as it draws them, for the editor to pick and frame the
 * text by.
 */

import type { CapEdge, TextAlign, TextLine, TextVAlign } from './frame-types.ts';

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

/** What `capEdgeOf` needs of a text as drawn. */
interface EdgeMetrics {
  readonly ascent: number;
  readonly descent: number;
  readonly capHeight: number;
  readonly leftBearing: number;
  readonly rightBearing: number;
}

/**
 * The cap edge of a one-line text whose `valign` is `valign`. The font's box runs from `ascent`
 * above the baseline to `descent` below it; the cap box from `capHeight` above to the baseline.
 * The renderer holds the font's box by its `valign`, so the glyphs move down by the difference of
 * where the baseline is in the two boxes: the cap box's top is the font box's top (`capHeight`
 * for `ascent`), its middle is its middle, its bottom is the baseline instead of `descent` below
 * it, and a baseline stays. Across, the ink is centred by moving it half the difference of the
 * bearings.
 */
export function capEdgeOf(metrics: EdgeMetrics, valign: TextVAlign): CapEdge {
  const { ascent, descent, capHeight } = metrics;
  const shiftY =
    valign === 'top'
      ? capHeight - ascent
      : valign === 'middle'
        ? (capHeight - ascent + descent) / 2
        : valign === 'bottom'
          ? descent
          : 0;
  return {
    height: capHeight,
    shiftX: (metrics.rightBearing - metrics.leftBearing) / 2,
    shiftY,
  };
}

/** The height of a line of text as a box: the font's, or a capital letter's with a cap edge. */
export function textHeight(node: {
  readonly ascent: number;
  readonly descent: number;
  readonly capEdge?: CapEdge;
}): number {
  return node.capEdge === undefined ? node.ascent + node.descent : node.capEdge.height;
}
