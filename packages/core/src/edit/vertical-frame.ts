import { LAYOUT_RECT_LIMITS, REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';

const { horizontal, vertical } = REFERENCE_FRAMES;

/** Vertical reference pixels per horizontal one. */
export const PICTURE_SCALE = vertical.width / horizontal.width;

/** A horizontal picture as large as the vertical frame is wide, in its middle. */
export const MIDDLE_PICTURE: Readonly<LayoutRect> = Object.freeze({
  x: 0,
  y: (vertical.height - horizontal.height * PICTURE_SCALE) / 2,
  width: vertical.width,
  height: horizontal.height * PICTURE_SCALE,
});

/** Where the playfield of a horizontal video is when nothing places it. */
export const HORIZONTAL_PLAYFIELD: Readonly<LayoutRect> = Object.freeze({
  x: 384,
  y: 126,
  width: 1152,
  height: 864,
});

export function middleRect(rect: Readonly<LayoutRect>): LayoutRect {
  const width = Math.max(LAYOUT_RECT_LIMITS.size.min, rect.width * PICTURE_SCALE);
  const height = Math.max(LAYOUT_RECT_LIMITS.size.min, rect.height * PICTURE_SCALE);
  return {
    x: (rect.x + rect.width / 2) * PICTURE_SCALE - width / 2,
    y: MIDDLE_PICTURE.y + (rect.y + rect.height / 2) * PICTURE_SCALE - height / 2,
    width,
    height,
  };
}

export function recentredRect(rect: Readonly<LayoutRect>): LayoutRect {
  return {
    ...rect,
    x: (rect.x + rect.width / 2) * PICTURE_SCALE - rect.width / 2,
    y: MIDDLE_PICTURE.y + (rect.y + rect.height / 2) * PICTURE_SCALE - rect.height / 2,
  };
}

export function isMiddlePicture(rect: Readonly<LayoutRect> | null): boolean {
  return (
    rect !== null &&
    rect.x === MIDDLE_PICTURE.x &&
    rect.y === MIDDLE_PICTURE.y &&
    rect.width === MIDDLE_PICTURE.width &&
    rect.height === MIDDLE_PICTURE.height
  );
}
