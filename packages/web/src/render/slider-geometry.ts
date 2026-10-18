/**
 * Mesh of a slider body.
 *
 * The body is the set of points within `radius` of the slider path. The mesh
 * does not carry colours; every vertex carries its **nearness** to the path:
 * 1 on the path, 0 at distance `radius`. Rendered with MAX blending, the
 * overlapping pieces (segment quads, joint fans, self-crossing parts of the
 * path) resolve to the nearness to the closest path point, which the body
 * shader then maps through the one-dimensional border/track gradient.
 *
 * Pieces:
 * - per segment, a quad on each side from the path (1) to the edge (0);
 * - per interior vertex, a fan on the outside of the turn;
 * - a half disc at each end.
 */

import type { Vec2 } from '@ord/core';

export interface SliderBodyGeometry {
  /** x, y pairs in the path's coordinate space. */
  readonly positions: Float32Array;
  /** Nearness per vertex: 1 on the path, 0 on the outline. */
  readonly nearness: Float32Array;
  readonly indices: Uint32Array;
  /** Bounding box of the body (path bounds grown by `radius`). */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Largest angle between two rim vertices of a fan, in radians. */
const MAX_FAN_STEP = Math.PI / 24;

/** Consecutive points closer than this are merged. */
const MIN_SEGMENT_LENGTH = 1e-3;

function normaliseAngle(angle: number): number {
  let a = angle % (2 * Math.PI);
  if (a > Math.PI) a -= 2 * Math.PI;
  else if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

/**
 * Builds the body mesh of the polyline `points` (at least one point).
 * A degenerate path (all points coincide) gives a disc.
 */
export function buildSliderBodyGeometry(
  points: readonly Vec2[],
  radius: number,
): SliderBodyGeometry {
  // Drop zero-length segments: they have no direction.
  const path: Vec2[] = [];
  for (const point of points) {
    const last = path[path.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < MIN_SEGMENT_LENGTH) continue;
    path.push(point);
  }
  if (path.length === 0) throw new Error('A slider path needs at least one point');

  const positions: number[] = [];
  const nearness: number[] = [];
  const indices: number[] = [];

  const vertex = (x: number, y: number, value: number): number => {
    positions.push(x, y);
    nearness.push(value);
    return nearness.length - 1;
  };

  /** Fan around `centre` from angle `from` sweeping by `sweep` radians (either sign). */
  const fan = (centre: Vec2, from: number, sweep: number): void => {
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / MAX_FAN_STEP));
    const hub = vertex(centre.x, centre.y, 1);
    let previous = vertex(
      centre.x + Math.cos(from) * radius,
      centre.y + Math.sin(from) * radius,
      0,
    );
    for (let step = 1; step <= steps; step++) {
      const angle = from + (sweep * step) / steps;
      const current = vertex(
        centre.x + Math.cos(angle) * radius,
        centre.y + Math.sin(angle) * radius,
        0,
      );
      indices.push(hub, previous, current);
      previous = current;
    }
  };

  if (path.length === 1) {
    fan(path[0]!, 0, 2 * Math.PI);
  } else {
    const angles: number[] = [];
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i]!;
      const b = path[i + 1]!;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      angles.push(angle);

      const nx = -Math.sin(angle) * radius;
      const ny = Math.cos(angle) * radius;
      const a0 = vertex(a.x, a.y, 1);
      const b0 = vertex(b.x, b.y, 1);
      const aLeft = vertex(a.x + nx, a.y + ny, 0);
      const bLeft = vertex(b.x + nx, b.y + ny, 0);
      const aRight = vertex(a.x - nx, a.y - ny, 0);
      const bRight = vertex(b.x - nx, b.y - ny, 0);
      indices.push(a0, b0, bLeft, a0, bLeft, aLeft);
      indices.push(a0, bRight, b0, a0, aRight, bRight);
    }

    // Caps: half discs behind the first point and beyond the last one.
    fan(path[0]!, angles[0]! + Math.PI / 2, Math.PI);
    fan(path[path.length - 1]!, angles[angles.length - 1]! - Math.PI / 2, Math.PI);

    // Joints: the quads of neighbouring segments leave a wedge open on the
    // outside of each turn.
    for (let i = 1; i < path.length - 1; i++) {
      const turn = normaliseAngle(angles[i]! - angles[i - 1]!);
      if (Math.abs(turn) < 1e-4) continue;
      // The outside is the side away from the turn direction.
      const side = turn > 0 ? -Math.PI / 2 : Math.PI / 2;
      fan(path[i]!, angles[i - 1]! + side, turn);
    }
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of path) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }

  return {
    positions: new Float32Array(positions),
    nearness: new Float32Array(nearness),
    indices: new Uint32Array(indices),
    minX: minX - radius,
    minY: minY - radius,
    maxX: maxX + radius,
    maxY: maxY + radius,
  };
}

// ---- Gradient ----------------------------------------------------------

/**
 * Portions of the body radius, measured from the outline inwards (the axis
 * of the nearness value): a soft shadow outside the visible circle radius
 * (59 of 64), then the border, then the track.
 */
export const BODY_SHADOW_PORTION = 1 - 59 / 64;
const BODY_BORDER_PORTION = 0.128 * 0.77;
/** Nearness at which the border ends and the track begins. */
export const BODY_TRACK_START = BODY_SHADOW_PORTION + BODY_BORDER_PORTION;
/** Opacity of the track. */
export const BODY_TRACK_ALPHA = 0.7;
/** Opacity of the shadow where it meets the border. */
export const BODY_SHADOW_ALPHA = 0.25;

export interface Rgb01 {
  r: number;
  g: number;
  b: number;
}

/** Track colour at the border: the accent colour slightly darkened. */
export function trackOuterColour(accent: Rgb01): Rgb01 {
  return { r: accent.r / 1.1, g: accent.g / 1.1, b: accent.b / 1.1 };
}

/** Track colour on the path: the accent colour lightened in a way that also works for dark colours. */
export function trackInnerColour(accent: Rgb01): Rgb01 {
  const amount = 0.25;
  const lighten = (c: number): number => Math.min(1, c * (1 + 0.5 * amount) + amount);
  return { r: lighten(accent.r), g: lighten(accent.g), b: lighten(accent.b) };
}
