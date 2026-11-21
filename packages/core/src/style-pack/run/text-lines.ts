/**
 * Where the lines of a text that wraps are in its box: the renderer breaks the text into lines
 * (and measures them); this places them as it draws them, for the editor to pick and frame the
 * text by.
 */

import type { TextAlign, TextLine, TextVAlign } from './frame-types.ts';

/** How far along a box (or a slot, or a block of lines) the point a text is held by is. */
export const ALIGN_SHARE = { left: 0, center: 0.5, right: 1 } as const;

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
  },
  align: TextAlign,
  valign: TextVAlign,
  box: { readonly width: number; readonly height: number },
): TextLine[] {
  const widest = Math.max(0, ...metrics.lines);
  const anchor = ALIGN_SHARE[align];
  const left = box.width * anchor - widest * anchor;
  const block = metrics.lineHeight * metrics.lines.length;
  const top =
    valign === 'top'
      ? 0
      : valign === 'middle'
        ? (box.height - block) / 2
        : valign === 'bottom'
          ? box.height - block
          : box.height - metrics.ascent;
  return metrics.lines.map((width, index) => ({
    x: left + (widest - width) * anchor,
    y: top + index * metrics.lineHeight,
    width,
    height: metrics.lineHeight,
  }));
}
