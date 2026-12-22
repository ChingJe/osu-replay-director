/**
 * A horizontal picture in a vertical video: as wide as the video, in the middle of its height
 * (see `shrink-timeline.ts` and `shrink-tracks.ts` for what is moved there).
 */

import { LAYOUT_RECT_LIMITS, REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';

const { horizontal, vertical } = REFERENCE_FRAMES;

/** The track of the blurred picture behind a horizontal one. */
export const BACKDROP_TRACK = 'vertical-backdrop';

/** Vertical reference pixels per horizontal one: 0.5625. */
export const SHRINK_SCALE = vertical.width / horizontal.width;

/** Where the whole horizontal frame is in the vertical one: 0, 656.25, 1080 × 607.5. */
export const SHRUNK_FRAME: Readonly<LayoutRect> = Object.freeze({
  x: 0,
  y: (vertical.height - horizontal.height * SHRINK_SCALE) / 2,
  width: vertical.width,
  height: horizontal.height * SHRINK_SCALE,
});

/** Where a box of the horizontal frame is in the vertical one; no side gets below the least a box has. */
export function shrunkRect(rect: Readonly<LayoutRect>): LayoutRect {
  const width = Math.max(LAYOUT_RECT_LIMITS.size.min, rect.width * SHRINK_SCALE);
  const height = Math.max(LAYOUT_RECT_LIMITS.size.min, rect.height * SHRINK_SCALE);
  return {
    x: (rect.x + rect.width / 2) * SHRINK_SCALE - width / 2,
    y: SHRUNK_FRAME.y + (rect.y + rect.height / 2) * SHRINK_SCALE - height / 2,
    width,
    height,
  };
}

/** `rect` at its own size, its centre where the centre of it is in the vertical frame. */
export function recentredRect(rect: Readonly<LayoutRect>): LayoutRect {
  return {
    ...rect,
    x: (rect.x + rect.width / 2) * SHRINK_SCALE - rect.width / 2,
    y: SHRUNK_FRAME.y + (rect.y + rect.height / 2) * SHRINK_SCALE - rect.height / 2,
  };
}

export function isShrunkFrame(rect: Readonly<LayoutRect> | null): boolean {
  return (
    rect !== null &&
    rect.x === SHRUNK_FRAME.x &&
    rect.y === SHRUNK_FRAME.y &&
    rect.width === SHRUNK_FRAME.width &&
    rect.height === SHRUNK_FRAME.height
  );
}
