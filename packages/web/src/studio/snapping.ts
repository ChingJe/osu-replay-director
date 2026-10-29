/**
 * Snapping in the studio's monitor: a box being moved or resized is pulled to the lines near its
 * edges and centre (the frame's edges and centre, the safe areas' edges, the other elements'
 * edges and centres), and the lines it lands on are shown as guides. Pure, in reference pixels.
 */

import type { LayoutRect } from '@ord/core';
import type { Handle } from './layout-edit.ts';

/** The reference frame. */
const FRAME = { width: 1920, height: 1080 } as const;

/**
 * The safe areas of broadcast video, as fractions of the frame kept clear around them: titles
 * stay within the inner 90 % (title safe), anything that matters within 93 % (action safe).
 */
export const SAFE_AREAS = Object.freeze([
  { name: 'Title safe', fraction: 0.9 },
  { name: 'Action safe', fraction: 0.93 },
]);

/** A safe area's rectangle in the reference frame. */
export function safeRect(fraction: number): LayoutRect {
  const width = FRAME.width * fraction;
  const height = FRAME.height * fraction;
  return { x: (FRAME.width - width) / 2, y: (FRAME.height - height) / 2, width, height };
}

/** Lines a box snaps to: vertical lines at `x`, horizontal ones at `y`. */
export interface SnapLines {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

/** A line a box landed on, to draw as a guide. */
export interface Guide {
  readonly axis: 'x' | 'y';
  readonly at: number;
}

/** How near a box's edge must come to a line to snap to it, in reference pixels. */
export const SNAP_DISTANCE = 8;

/** The lines of the frame, the safe areas and `others` (the other elements' boxes). */
export function snapLines(others: readonly Readonly<LayoutRect>[]): SnapLines {
  const x: number[] = [0, FRAME.width / 2, FRAME.width];
  const y: number[] = [0, FRAME.height / 2, FRAME.height];
  for (const { fraction } of SAFE_AREAS) {
    const rect = safeRect(fraction);
    x.push(rect.x, rect.x + rect.width);
    y.push(rect.y, rect.y + rect.height);
  }
  for (const rect of others) {
    x.push(rect.x, rect.x + rect.width / 2, rect.x + rect.width);
    y.push(rect.y, rect.y + rect.height / 2, rect.y + rect.height);
  }
  return { x, y };
}

/**
 * The shift that brings the nearest of `points` onto the nearest of `lines` within `distance`,
 * and that line; null when none is that near.
 */
function nearest(
  points: readonly number[],
  lines: readonly number[],
  distance: number,
): { shift: number; at: number } | null {
  let best: { shift: number; at: number } | null = null;
  for (const point of points) {
    for (const line of lines) {
      const shift = line - point;
      if (
        Math.abs(shift) <= distance &&
        (best === null || Math.abs(shift) < Math.abs(best.shift))
      ) {
        best = { shift, at: line };
      }
    }
  }
  return best;
}

/** The guides a box shows: every line one of its edges or its centre lies on. */
function guidesOf(rect: Readonly<LayoutRect>, lines: SnapLines): Guide[] {
  const on = (value: number, list: readonly number[]): number[] =>
    list.filter((line) => Math.abs(line - value) < 0.01);
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const value of [rect.x, rect.x + rect.width / 2, rect.x + rect.width]) {
    for (const line of on(value, lines.x)) xs.add(line);
  }
  for (const value of [rect.y, rect.y + rect.height / 2, rect.y + rect.height]) {
    for (const line of on(value, lines.y)) ys.add(line);
  }
  return [
    ...[...xs].map((at): Guide => ({ axis: 'x', at })),
    ...[...ys].map((at): Guide => ({ axis: 'y', at })),
  ];
}

/** `rect` moved onto the nearest lines within `distance` on each axis, and its guides. */
export function snapMove(
  rect: Readonly<LayoutRect>,
  lines: SnapLines,
  distance = SNAP_DISTANCE,
): { rect: LayoutRect; guides: Guide[] } {
  const x = nearest([rect.x, rect.x + rect.width / 2, rect.x + rect.width], lines.x, distance);
  const y = nearest([rect.y, rect.y + rect.height / 2, rect.y + rect.height], lines.y, distance);
  const snapped = {
    x: rect.x + (x?.shift ?? 0),
    y: rect.y + (y?.shift ?? 0),
    width: rect.width,
    height: rect.height,
  };
  return { rect: snapped, guides: guidesOf(snapped, lines) };
}

/**
 * `rect`, being resized by `handle`, with the edges the handle moves pulled onto the nearest
 * lines within `distance`. With `uniform`, only the nearer of the two moving edges snaps and the
 * other side follows the proportions (the opposite corner, or the middle of the opposite edge,
 * stays where it is).
 */
export function snapResize(
  rect: Readonly<LayoutRect>,
  handle: Handle,
  uniform: boolean,
  lines: SnapLines,
  distance = SNAP_DISTANCE,
): { rect: LayoutRect; guides: Guide[] } {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.startsWith('n');
  const south = handle.startsWith('s');
  const xEdge = west ? rect.x : east ? rect.x + rect.width : null;
  const yEdge = north ? rect.y : south ? rect.y + rect.height : null;
  const x = xEdge === null ? null : nearest([xEdge], lines.x, distance);
  const y = yEdge === null ? null : nearest([yEdge], lines.y, distance);
  let { width, height } = rect;
  if (uniform) {
    const useX = x !== null && (y === null || Math.abs(x.shift) <= Math.abs(y.shift));
    const aspect = rect.width / rect.height;
    if (useX) {
      width = rect.width + (west ? -x.shift : x.shift);
      height = width / aspect;
    } else if (y !== null) {
      height = rect.height + (north ? -y.shift : y.shift);
      width = height * aspect;
    }
  } else {
    if (x !== null) width = rect.width + (west ? -x.shift : x.shift);
    if (y !== null) height = rect.height + (north ? -y.shift : y.shift);
  }
  if (width < 1 || height < 1) return { rect: { ...rect }, guides: guidesOf(rect, lines) };
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const snapped = {
    x: west ? right - width : east ? rect.x : rect.x + (rect.width - width) / 2,
    y: north ? bottom - height : south ? rect.y : rect.y + (rect.height - height) / 2,
    width,
    height,
  };
  return { rect: snapped, guides: guidesOf(snapped, lines) };
}
