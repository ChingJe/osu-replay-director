/**
 * Snapping in the studio's monitor: a box being moved or resized is pulled to the lines near its
 * edges and centre (the frame's edges and centre, the safe areas' edges, the other elements'
 * edges and centres), and the lines it lands on are shown as guides. Pure, in reference pixels.
 */

import { REFERENCE_FRAMES } from '@ord/core';
import type { FrameShape, LayoutRect } from '@ord/core';
import { freeArea } from '@ord/core/edit';
import type { CoveredArea } from '@ord/core/edit';
import { COVERED_BY_ANY } from './platform-areas.ts';

/**
 * The safe areas of broadcast video (drawn over a horizontal one), as fractions of the frame kept
 * clear around them: titles stay within the inner 90 % (title safe), anything that matters within
 * 93 % (action safe).
 */
export const SAFE_AREAS = Object.freeze([
  { name: 'Title safe', fraction: 0.9 },
  { name: 'Action safe', fraction: 0.93 },
]);

/** A safe area's rectangle in the reference frame `frame`. */
export function safeRect(fraction: number, frame: Readonly<LayoutRect>): LayoutRect {
  const width = frame.width * fraction;
  const height = frame.height * fraction;
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height };
}

/** How far down a box goes: from `top` to `bottom`. */
export interface Reach {
  readonly top: number;
  readonly bottom: number;
}

/** Lines a box snaps to: vertical lines at `x`, horizontal ones at `y`. */
export interface SnapLines {
  readonly x: readonly number[];
  readonly y: readonly number[];
  /** Vertical lines for the boxes that reach into their height only. */
  readonly partOfX?: readonly (Reach & { readonly at: number })[];
}

/** The vertical lines there are for a box that would have `reachAt(x)` once it is on the line at `x`. */
export function linesAcross(
  { x, partOfX = [] }: SnapLines,
  reachAt: (x: number) => Reach,
): readonly number[] {
  const near = partOfX.filter((line) => {
    const { top, bottom } = reachAt(line.at);
    return bottom > line.top && top < line.bottom;
  });
  return [...x, ...near.map(({ at }) => at)];
}

/** A line a box landed on, to draw as a guide. */
export interface Guide {
  readonly axis: 'x' | 'y';
  readonly at: number;
}

/** How near a box's edge must come to a line to snap to it, in reference pixels. */
export const SNAP_DISTANCE = 8;

/**
 * The lines of the reference frame of `shape` and of its safe areas, shown or not: in a vertical
 * one the edges of what `covered` leaves free, or all the platforms while it is null, and the left
 * edge of its buttons.
 */
export function frameLines(shape: FrameShape, covered: CoveredArea | null): SnapLines {
  const frame = REFERENCE_FRAMES[shape];
  const x: number[] = [0, frame.width / 2, frame.width];
  const y: number[] = [0, frame.height / 2, frame.height];
  const area = shape === 'vertical' ? (covered ?? COVERED_BY_ANY) : null;
  const safe =
    area === null ? SAFE_AREAS.map(({ fraction }) => safeRect(fraction, frame)) : [freeArea(area)];
  for (const rect of safe) {
    x.push(rect.x, rect.x + rect.width);
    y.push(rect.y, rect.y + rect.height);
  }
  if (area?.buttons === undefined) return { x, y };
  const { left, top, bottom } = area.buttons;
  return { x, y, partOfX: [{ at: left, top, bottom }] };
}

/** The lines of the frame (`frame`) and of `others` (the other elements' boxes). */
export function snapLines(others: readonly Readonly<LayoutRect>[], frame: SnapLines): SnapLines {
  const x = [...frame.x];
  const y = [...frame.y];
  for (const rect of others) {
    x.push(rect.x, rect.x + rect.width / 2, rect.x + rect.width);
    y.push(rect.y, rect.y + rect.height / 2, rect.y + rect.height);
  }
  return { ...frame, x, y };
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
function guidesOf(
  rect: Readonly<LayoutRect>,
  lines: { readonly x: readonly number[]; readonly y: readonly number[] },
): Guide[] {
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

/**
 * `rect` moved onto the nearest lines within `distance` on each axis, and its guides. `reachOf`:
 * how far down goes what `rect`, moved up or down already, stands for.
 */
export function snapMove(
  rect: Readonly<LayoutRect>,
  lines: SnapLines,
  distance = SNAP_DISTANCE,
  reachOf: (moved: LayoutRect) => Reach = ({ y, height }) => ({ top: y, bottom: y + height }),
): { rect: LayoutRect; guides: Guide[] } {
  const y = nearest([rect.y, rect.y + rect.height / 2, rect.y + rect.height], lines.y, distance);
  const moved = { ...rect, y: rect.y + (y?.shift ?? 0) };
  const across = linesAcross(lines, () => reachOf(moved));
  const x = nearest([rect.x, rect.x + rect.width / 2, rect.x + rect.width], across, distance);
  const snapped = { ...moved, x: rect.x + (x?.shift ?? 0) };
  return { rect: snapped, guides: guidesOf(snapped, { x: across, y: lines.y }) };
}
