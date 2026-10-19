/**
 * Slider path: the control points of a slider turned into a polyline of the
 * declared length, with lookups by distance.
 *
 * Ported from osu!lazer's `SliderPath` and the legacy control point handling of
 * `ConvertHitObjectParser` (Copyright (c) ppy Pty Ltd, MIT Licence).
 */

import { clamp, distance } from '../math.ts';
import type { Vec2 } from '../types.ts';
import type { SliderCurveType } from '../beatmap/types.ts';
import type { CircularArc } from './path-approximator.ts';
import {
  CATMULL_DETAIL,
  bezierToPiecewiseLinear,
  catmullToPiecewiseLinear,
  circularArcPointCount,
  circularArcProperties,
  circularArcToPiecewiseLinear,
  isCollinear,
} from './path-approximator.ts';

export interface SliderPath {
  /** Polyline vertices relative to the slider's head position. Never empty. */
  readonly points: readonly Vec2[];
  /** Distance along the path at each vertex; same length as `points`, starts at 0. */
  readonly cumulativeLength: readonly number[];
  /**
   * Total length of the path. Equals the declared length, except when the
   * curve is shorter and cannot be extended (its last two vertices coincide)
   * or when no length was declared.
   */
  readonly length: number;
  /** Length of the curve as drawn by its control points, before trimming or extending. */
  readonly calculatedLength: number;
  /**
   * The circular arc the whole curve is, for a perfect-circle slider drawn
   * as one (`points` approximates it); absent otherwise.
   */
  readonly arc?: CircularArc;
}

/** A control point; one with a type starts a new segment of that curve type. */
interface PathControlPoint {
  position: Vec2;
  type: SliderCurveType | null;
}

/** Perfect-circle arcs needing this many vertices or more are drawn as beziers instead. */
const MAX_ARC_POINTS = 1000;

/** Catmull vertices closer than this to the last kept vertex are dropped, as stable does. */
const CATMULL_OPTIMISE_DISTANCE = 6;

function equal(a: Vec2, b: Vec2): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * Assigns segment types to control points the way stable interprets a slider:
 *
 * - a perfect curve needs exactly three points, otherwise it is a bezier; three
 *   collinear points make a straight line;
 * - two consecutive identical points end one segment and start the next (the
 *   duplicate is dropped), except for Catmull curves and for a duplicate at
 *   the very end of the list.
 */
function toControlPoints(curveType: SliderCurveType, points: readonly Vec2[]): PathControlPoint[] {
  let type = curveType;
  if (type === 'P') {
    if (points.length !== 3) type = 'B';
    else if (isCollinear(points[0]!, points[1]!, points[2]!)) type = 'L';
  }

  const vertices: PathControlPoint[] = points.map((position) => ({ position, type: null }));
  if (vertices.length === 0) return vertices;
  vertices[0]!.type = type;

  const result: PathControlPoint[] = [];
  let startIndex = 0;
  let endIndex = 0;
  while (++endIndex < vertices.length) {
    if (!equal(vertices[endIndex]!.position, vertices[endIndex - 1]!.position)) continue;
    // Catmull sliders are a single segment; only a duplicate of the head is dropped.
    if (type === 'C' && endIndex > 1) continue;
    // A duplicate that ends the list stays part of the current segment.
    if (endIndex === vertices.length - 1) continue;

    vertices[endIndex - 1]!.type = type;
    for (let i = startIndex; i < endIndex; i++) result.push(vertices[i]!);
    startIndex = endIndex + 1;
  }
  for (let i = startIndex; i < endIndex; i++) result.push(vertices[i]!);
  return result;
}

interface SubPath {
  points: Vec2[];
  /** Length removed by Catmull optimisation that still counts towards the path length. */
  optimisedLength: number;
  /** The arc the sub-path approximates, when it is one. */
  arc?: CircularArc;
}

function catmullSubPath(vertices: readonly Vec2[]): SubPath {
  const full = catmullToPiecewiseLinear(vertices);
  const points: Vec2[] = [];
  let optimisedLength = 0;

  // Keep a vertex only when it is far enough from the last kept one, is the
  // last vertex of a control point pair, or ends the path.
  const segmentLength = CATMULL_DETAIL * 2;
  let lastStart: Vec2 | null = null;
  let lengthRemovedSinceStart = 0;
  for (let i = 0; i < full.length; i++) {
    if (lastStart === null) {
      points.push(full[i]!);
      lastStart = full[i]!;
      continue;
    }
    const distFromStart = distance(lastStart, full[i]!);
    lengthRemovedSinceStart += distance(full[i - 1]!, full[i]!);
    if (
      distFromStart > CATMULL_OPTIMISE_DISTANCE ||
      (i + 1) % segmentLength === 0 ||
      i === full.length - 1
    ) {
      points.push(full[i]!);
      optimisedLength += lengthRemovedSinceStart - distFromStart;
      lastStart = null;
      lengthRemovedSinceStart = 0;
    }
  }
  return { points, optimisedLength };
}

function calculateSubPath(vertices: readonly Vec2[], type: SliderCurveType): SubPath {
  switch (type) {
    case 'L':
      return { points: vertices.slice(), optimisedLength: 0 };
    case 'P': {
      if (vertices.length !== 3) break;
      const arc = circularArcProperties(vertices[0]!, vertices[1]!, vertices[2]!);
      if (arc === null) break;
      if (circularArcPointCount(arc) >= MAX_ARC_POINTS) break;
      return { points: circularArcToPiecewiseLinear(arc), optimisedLength: 0, arc };
    }
    case 'C':
      return catmullSubPath(vertices);
    case 'B':
      break;
  }
  return { points: bezierToPiecewiseLinear(vertices), optimisedLength: 0 };
}

/**
 * Builds the path of a slider.
 *
 * @param curveType Curve type letter from the file.
 * @param controlPoints All control points relative to the head, starting with the head itself at (0, 0).
 * @param expectedLength Declared length in osu! pixels; null (or 0) to use the curve's own length.
 */
export function createSliderPath(
  curveType: SliderCurveType,
  controlPoints: readonly Vec2[],
  expectedLength: number | null,
): SliderPath {
  const control = toControlPoints(curveType, controlPoints);
  const points: Vec2[] = [];
  let optimisedLength = 0;
  const arcs: (CircularArc | undefined)[] = [];

  let start = 0;
  for (let i = 0; i < control.length; i++) {
    if (control[i]!.type === null && i < control.length - 1) continue;

    const vertices = control.slice(start, i + 1).map((point) => point.position);
    const type = control[start]!.type ?? 'L';
    if (vertices.length === 1) {
      points.push(vertices[0]!);
    } else if (vertices.length > 1) {
      const sub = calculateSubPath(vertices, type);
      arcs.push(sub.arc);
      optimisedLength += sub.optimisedLength;
      // The segment starts where the previous one ended; do not repeat that vertex.
      const skipFirst =
        points.length > 0 && sub.points.length > 0 && equal(points.at(-1)!, sub.points[0]!);
      for (let j = skipFirst ? 1 : 0; j < sub.points.length; j++) points.push(sub.points[j]!);
    }
    start = i;
  }

  if (points.length === 0) points.push({ x: 0, y: 0 });

  let calculatedLength = optimisedLength;
  const cumulativeLength: number[] = [0];
  for (let i = 0; i < points.length - 1; i++) {
    calculatedLength += distance(points[i]!, points[i + 1]!);
    cumulativeLength.push(calculatedLength);
  }

  const expected = expectedLength !== null && expectedLength > 0 ? expectedLength : null;
  if (expected !== null && calculatedLength !== expected) {
    fitToLength(points, cumulativeLength, calculatedLength, expected);
  }

  const arc = arcs.length === 1 ? arcs[0] : undefined;
  return {
    points,
    cumulativeLength,
    length: cumulativeLength.at(-1)!,
    calculatedLength,
    ...(arc ? { arc } : {}),
  };
}

/** Trims the polyline to `expected`, or extends its last segment to reach it. */
function fitToLength(
  points: Vec2[],
  cumulativeLength: number[],
  calculatedLength: number,
  expected: number,
): void {
  // Stable does not extend a path whose last two vertices coincide: there is
  // no direction to extend along.
  if (points.length >= 2 && expected > calculatedLength && equal(points.at(-1)!, points.at(-2)!)) {
    return;
  }

  // The length at the last vertex is about to change.
  cumulativeLength.pop();
  let pathEndIndex = points.length - 1;

  if (calculatedLength > expected) {
    // Drop every vertex at or beyond the expected length.
    while (cumulativeLength.length > 0 && cumulativeLength.at(-1)! >= expected) {
      cumulativeLength.pop();
      points.splice(pathEndIndex--, 1);
    }
  }

  if (pathEndIndex <= 0) {
    // Nothing left but the head.
    points.length = 1;
    cumulativeLength.length = 0;
    cumulativeLength.push(0);
    return;
  }

  const from = points[pathEndIndex - 1]!;
  const to = points[pathEndIndex]!;
  const segment = distance(from, to);
  const remaining = expected - cumulativeLength.at(-1)!;
  points[pathEndIndex] = {
    x: from.x + ((to.x - from.x) / segment) * remaining,
    y: from.y + ((to.y - from.y) / segment) * remaining,
  };
  cumulativeLength.push(expected);
}

/** Index of the first vertex whose cumulative length is >= `d`. */
function indexOfDistance(path: SliderPath, d: number): number {
  const lengths = path.cumulativeLength;
  let low = 0;
  let high = lengths.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lengths[mid]! < d) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Position at `progress` (0 = head, 1 = end of the path), relative to the
 * slider's head position. Progress is along the path, not through the
 * slider's repeats.
 */
export function pathPositionAt(path: SliderPath, progress: number): Vec2 {
  const d = clamp(progress, 0, 1) * path.length;
  const i = indexOfDistance(path, d);
  const points = path.points;
  if (i <= 0) return points[0]!;
  if (i >= points.length) return points.at(-1)!;

  const p0 = points[i - 1]!;
  const p1 = points[i]!;
  const d0 = path.cumulativeLength[i - 1]!;
  const d1 = path.cumulativeLength[i]!;
  if (Math.abs(d1 - d0) <= 1e-7) return p0;

  const w = (d - d0) / (d1 - d0);
  return { x: p0.x + (p1.x - p0.x) * w, y: p0.y + (p1.y - p0.y) * w };
}

/**
 * Direction of travel at `progress` when moving from head to end, as an angle
 * in radians (0 = +x, positive towards +y, i.e. clockwise on screen). Add π
 * for the direction on a reversed span. A path without any extent yields 0.
 */
export function pathAngleAt(path: SliderPath, progress: number): number {
  const points = path.points;
  if (points.length < 2) return 0;

  const d = clamp(progress, 0, 1) * path.length;
  // Segment `s` runs from vertex s to vertex s + 1.
  const segment = Math.min(points.length - 2, Math.max(0, indexOfDistance(path, d) - 1));

  // Zero-length segments have no direction; use the nearest one that does.
  for (let offset = 0; offset < points.length; offset++) {
    for (const s of [segment + offset, segment - offset]) {
      if (s < 0 || s > points.length - 2) continue;
      const dx = points[s + 1]!.x - points[s]!.x;
      const dy = points[s + 1]!.y - points[s]!.y;
      if (dx !== 0 || dy !== 0) return Math.atan2(dy, dx);
    }
  }
  return 0;
}
