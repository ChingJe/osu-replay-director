/**
 * The arithmetic of a drag on the monitor, in reference pixels: how far a box moved once it snaps
 * to the frame's centre and edges and to the other boxes, and by what factor a corner dragged
 * scales it about a fixed point. Pure; the edits it feeds are made by the monitor.
 */

import type { LayoutRect } from '@ord/core';
import type { Point } from './monitor-pick.ts';
import { SNAP_DISTANCE, linesAcross, snapMove } from '../../geometry/snapping.ts';
import type { Guide, Reach, SnapLines } from '../../geometry/snapping.ts';

/** A corner of a box, named by where it is when the box is unturned. */
export type Corner = 'nw' | 'ne' | 'se' | 'sw';

export const CORNERS: readonly Corner[] = ['nw', 'ne', 'se', 'sw'];

/** The corner across the box from `corner`. */
export function opposite(corner: Corner): Corner {
  return CORNERS[(CORNERS.indexOf(corner) + 2) % 4]!;
}

/** The smallest factor a drag scales by (the edit refuses a scale out of range on its own). */
const LEAST_FACTOR = 0.01;

/** `value` to `decimals` places (two by default): a drag's numbers do not carry the noise of the pointer's float. */
export function tidy(value: number, decimals = 2): number {
  const unit = 10 ** decimals;
  return Math.round(value * unit) / unit;
}

/**
 * The move of a box (`bounds`, before the move) the pointer asks for, `delta`, with the box pulled
 * onto the nearest of `lines` when they are given; and the guides of the lines it lands on.
 */
export function movedBy(
  bounds: Readonly<LayoutRect>,
  delta: Point,
  lines: SnapLines | null,
): { delta: Point; guides: Guide[] } {
  const moved = { ...bounds, x: bounds.x + delta.x, y: bounds.y + delta.y };
  if (lines === null) return { delta: { x: tidy(delta.x), y: tidy(delta.y) }, guides: [] };
  const snapped = snapMove(moved, lines);
  return {
    delta: { x: tidy(snapped.rect.x - bounds.x), y: tidy(snapped.rect.y - bounds.y) },
    guides: snapped.guides,
  };
}

/**
 * The factor a corner dragged from `grabbed` to `pointer` scales by about `anchor`: how far the
 * pointer has gone along the line from the anchor through the corner, so that the box follows the
 * pointer and does not flip when the pointer crosses the anchor.
 */
export function factorOf(anchor: Point, grabbed: Point, pointer: Point): number {
  const dx = grabbed.x - anchor.x;
  const dy = grabbed.y - anchor.y;
  const length = dx * dx + dy * dy;
  if (length === 0) return 1;
  const along = ((pointer.x - anchor.x) * dx + (pointer.y - anchor.y) * dy) / length;
  return Math.max(LEAST_FACTOR, along);
}

/**
 * `factor`, changed so that the corner the drag moves (from `grabbed`, about `anchor`) lands on the
 * nearest line of `lines` within the snap distance, whichever of the two axes is nearer; and the
 * guide of that line. `bounds`: what is scaled, as it is at a factor of 1. `factor` itself when `lines` is null or nothing is near.
 */
export function scaledTo(
  anchor: Point,
  grabbed: Point,
  factor: number,
  lines: SnapLines | null,
  bounds: Readonly<LayoutRect>,
): { factor: number; guides: Guide[] } {
  if (lines === null) return { factor, guides: [] };
  const corner = {
    x: anchor.x + factor * (grabbed.x - anchor.x),
    y: anchor.y + factor * (grabbed.y - anchor.y),
  };
  const reachAt = (x: number): Reach => {
    const by = (x - anchor.x) / (grabbed.x - anchor.x);
    return {
      top: anchor.y + by * (bounds.y - anchor.y),
      bottom: anchor.y + by * (bounds.y + bounds.height - anchor.y),
    };
  };
  let best: { shift: number; factor: number; guide: Guide } | null = null;
  const consider = (axis: 'x' | 'y', value: number, span: number, along: readonly number[]) => {
    if (Math.abs(span) < 1) return;
    for (const at of along) {
      const shift = at - value;
      if (Math.abs(shift) > SNAP_DISTANCE) continue;
      if (best !== null && Math.abs(best.shift) <= Math.abs(shift)) continue;
      const origin = axis === 'x' ? anchor.x : anchor.y;
      const next = (at - origin) / span;
      if (next >= LEAST_FACTOR) best = { shift, factor: next, guide: { axis, at } };
    }
  };
  consider('x', corner.x, grabbed.x - anchor.x, linesAcross(lines, reachAt));
  consider('y', corner.y, grabbed.y - anchor.y, lines.y);
  const found = best as { factor: number; guide: Guide } | null;
  return found === null ? { factor, guides: [] } : { factor: found.factor, guides: [found.guide] };
}

/** `point` kept inside `frame` (its corner at 0, 0). */
export function clampedTo(point: Point, frame: Readonly<{ width: number; height: number }>): Point {
  return {
    x: Math.min(frame.width, Math.max(0, point.x)),
    y: Math.min(frame.height, Math.max(0, point.y)),
  };
}
