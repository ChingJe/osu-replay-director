/**
 * Drawing a frame upright when its file turns it (the rotation tag of a phone's video): one
 * transform for everything that draws frames to a canvas (the thumbnails, the source monitor), and
 * the same turn for the video element's texture (`groupD8Of`). Orientation numbers are those of
 * the media facts: the matrix `[a, b, c, d]` of each (see core's `orientation.ts`) takes a point
 * `(x, y)` of the stored frame to `(a x + c y, b x + d y)` of the shown one.
 */

import { orientationMatrix, swapsSides } from '@ord/core';
import type { Orientation } from '@ord/core';

/** The size a frame of `width` × `height` stored pixels is shown at once the file's turn is applied. */
export function shownSize(
  orientation: Orientation,
  width: number,
  height: number,
): { width: number; height: number } {
  return swapsSides(orientation) ? { width: height, height: width } : { width, height };
}

/**
 * The canvas transform `[a, b, c, d, e, f]` (`setTransform`) that draws a stored frame of
 * `width` × `height` pixels upright, filling the rectangle `shownSize` gives from its corner:
 * the turn, then the move that brings the turned frame back to the origin.
 */
export function orientTransform(
  orientation: Orientation,
  width: number,
  height: number,
): [number, number, number, number, number, number] {
  const [a, b, c, d] = orientationMatrix(orientation);
  const e = -(Math.min(0, a * width) + Math.min(0, c * height));
  const f = -(Math.min(0, b * width) + Math.min(0, d * height));
  return [a, b, c, d, e, f];
}
