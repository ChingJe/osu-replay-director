/**
 * The box a picture or video dropped on the monitor gets as an element: its longer side is a third
 * of the picture's longer side, in the proportions of the file (turned upright), centred on the
 * place it was dropped and kept inside the picture; each further file of one drop is moved a step
 * down and to the right so that they do not hide each other.
 */

import { REFERENCE_FRAME } from '@ord/core';
import type { LayoutRect } from '@ord/core';

/** How far each further file of a drop is moved from the one before it, reference pixels. */
export const STAGGER = 48;

/** The longer side of a dropped element, reference pixels. */
const LONG_SIDE = Math.max(REFERENCE_FRAME.width, REFERENCE_FRAME.height) / 3;

/** What the box is made of when the file's proportions are not known yet: a landscape one. */
export const LANDSCAPE: Readonly<{ width: number; height: number }> = { width: 16, height: 9 };

/**
 * The box of the file number `index` (from 0) of a drop at `point` (reference pixels), for a file
 * whose upright picture is `shape` (only its proportions count).
 */
export function droppedBox(
  point: Readonly<{ x: number; y: number }>,
  shape: Readonly<{ width: number; height: number }>,
  index: number,
): LayoutRect {
  const landscape = shape.width >= shape.height;
  const width = landscape ? LONG_SIDE : (LONG_SIDE * shape.width) / shape.height;
  const height = landscape ? (LONG_SIDE * shape.height) / shape.width : LONG_SIDE;
  const centreX = point.x + index * STAGGER;
  const centreY = point.y + index * STAGGER;
  return {
    x: Math.round(Math.min(REFERENCE_FRAME.width - width, Math.max(0, centreX - width / 2))),
    y: Math.round(Math.min(REFERENCE_FRAME.height - height, Math.max(0, centreY - height / 2))),
    width: Math.round(width),
    height: Math.round(height),
  };
}
