/**
 * The plate behind a text (`plate`): a box that follows the text as drawn, in the node's own
 * coordinates, for the renderer to draw under the glyphs.
 */

import type { TextAlign, TextPlate, TextVAlign } from './frame-types.ts';
import type { Raw } from './program.ts';
import { number, paintOf, strokeOf } from './raw-values.ts';
import { wrappedLines } from './text-lines.ts';
import type { TextMetrics } from './text-measure.ts';

/**
 * The plate of a text whose lines are `drawn` (as drawn: after any shrinking) in a node box
 * `box`. Its width is the widest line plus the padding either side, and no wider than the node
 * when it has a width (then it is the node's width and starts at the node's left edge); its
 * height is `height`, or the lines' block plus the padding above and below. It is centred on the
 * lines, wherever the alignment put them, and its corners are held to half its short side. A
 * `slant` makes it a parallelogram (and its corners square, with or without a stroke), held to
 * the plate's width. Null
 * where the plate's fill is not a paint.
 */
export function plateOf(
  raw: Raw,
  drawn: Pick<TextMetrics, 'lines' | 'lineHeight' | 'ascent' | 'descent'>,
  align: TextAlign,
  valign: TextVAlign,
  box: { readonly width: number; readonly height: number },
): TextPlate | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { fill, stroke, radius, padding, height, slant } = raw as Record<string, Raw>;
  const paint = paintOf(fill);
  const placed = wrappedLines(drawn, align, valign, box);
  if (paint === null || placed.length === 0) return null;
  const side = (at: number): number =>
    Array.isArray(padding) ? Math.max(0, number(padding[at], 0)) : 0;
  const left = Math.min(...placed.map((line) => line.x));
  const right = Math.max(...placed.map((line) => line.x + line.width));
  const top = Math.min(...placed.map((line) => line.y));
  const bottom = Math.max(...placed.map((line) => line.y + line.height));
  let width = right - left + 2 * side(0);
  let x = (left + right) / 2 - width / 2;
  if (box.width > 0 && width > box.width) {
    // Held to the node, the plate is the node's width and so starts where the node does, not
    // centred on lines that may reach past it.
    width = box.width;
    x = 0;
  }
  const tall = number(height, 0);
  const high = tall > 0 ? tall : bottom - top + 2 * side(1);
  // A slant is no larger than the plate is wide: the two slanted ends then still meet at most.
  const lean = Math.min(Math.max(0, number(slant, 0)), width);
  return {
    x,
    y: (top + bottom) / 2 - high / 2,
    width,
    height: high,
    radius: Math.min(Math.max(0, number(radius, 0)), Math.min(width, high) / 2),
    fill: paint,
    stroke: strokeOf(stroke),
    ...(lean > 0 ? { slant: lean } : {}),
  };
}
