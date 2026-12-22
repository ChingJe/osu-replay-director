import { LAYOUT_RECT_LIMITS, REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type { EditTimeline } from './edit-timeline.ts';

const { horizontal, vertical } = REFERENCE_FRAMES;

export const BACKDROP_TRACK = 'vertical-backdrop';

/** Whether a horizontal picture was put in the middle of the vertical frame. */
export function hasBackdrop(timeline: Readonly<Pick<EditTimeline, 'video'>>): boolean {
  return timeline.video.some(({ id }) => id === BACKDROP_TRACK);
}

/** Vertical reference pixels per horizontal one. */
export const SHRINK_SCALE = vertical.width / horizontal.width;

export const SHRUNK_FRAME: Readonly<LayoutRect> = Object.freeze({
  x: 0,
  y: (vertical.height - horizontal.height * SHRINK_SCALE) / 2,
  width: vertical.width,
  height: horizontal.height * SHRINK_SCALE,
});

/** Where the playfield of a horizontal video is when nothing places it. */
export const HORIZONTAL_PLAYFIELD: Readonly<LayoutRect> = Object.freeze({
  x: 384,
  y: 126,
  width: 1152,
  height: 864,
});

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
