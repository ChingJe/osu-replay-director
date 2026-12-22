/**
 * Slider path: the control points of a slider turned into a polyline of the
 * declared length, with lookups by distance.
 *
 * Ported from osu!lazer's `SliderPath` and the legacy control point handling of
 * `ConvertHitObjectParser` (Copyright (c) ppy Pty Ltd, MIT Licence).
 */

import { clamp, distance, partitionPoint } from '../math.ts';
import type { Vec2 } from '../types.ts';
import type { SliderCurveSegment } from '../beatmap/types.ts';
import type { CircularArc } from './path-approximator.ts';
import {
  CATMULL_DETAIL,
  bSplineToPiecewiseLinear,
  bezierToPiecewiseLinear,
  catmullToPiecewiseLinear,
  circularArcPointCount,
  circularArcProperties,
  circularArcToPiecewiseLinear,
  isCollinear,
} from './path-approximator.ts';
import { checkPathSize } from './slider-limit.ts';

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

type CurveType = Pick<SliderCurveSegment, 'type' | 'degree'>;

/** A control point; one with a curve type starts a new stretch of that type. */
interface PathControlPoint {
  position: Vec2;
  curve: CurveType | null;
}

/** Perfect-circle arcs needing this many vertices or more are drawn as beziers instead. */
const MAX_ARC_POINTS = 1000;

/** Catmull vertices closer than this to the last kept vertex are dropped, as stable does. */
const CATMULL_OPTIMISE_DISTANCE = 6;

/**
 * Pieces up to this long (osu! pixels) can be rounding residue, such as between a slider's head
 * and the first computed vertex of its arc, so their direction means nothing.
 */
const MIN_DIRECTED_PIECE = 1e-3;

function equal(a: Vec2, b: Vec2): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * The curve type of a segment that ends at `end` (the first point of the next segment; null for
 * the last one). A perfect curve needs exactly three points, `end` included. In the formats of
 * stable any other number makes a bezier, and three on one line a straight line; in lazer's own
 * only more than three do, and `calculateSubPath` deals with the rest.
 */
function curveTypeOf(
  segment: SliderCurveSegment,
  end: Vec2 | null,
  lazerFormat: boolean,
): CurveType {
  if (segment.type !== 'P') return segment;
  const points = end === null ? segment.points : [...segment.points, end];
  if (lazerFormat) return points.length > 3 ? { type: 'B' } : segment;
  if (points.length !== 3) return { type: 'B' };
  return isCollinear(points[0]!, points[1]!, points[2]!) ? { type: 'L' } : segment;
}

/**
 * Marks where the stretches of one curve type begin: at the start of every segment, and inside a
 * segment at two consecutive identical points (the duplicate is dropped), except for a duplicate
 * at the very end of the segment and, in the formats of stable, in Catmull curves.
 */
function toControlPoints(
  segments: readonly SliderCurveSegment[],
  lazerFormat: boolean,
): PathControlPoint[] {
  const result: PathControlPoint[] = [];
  segments.forEach((segment, index) => {
    const curve = curveTypeOf(segment, segments[index + 1]?.points[0] ?? null, lazerFormat);
    const vertices: PathControlPoint[] = segment.points.map((position) => ({
      position,
      curve: null,
    }));
    if (vertices.length === 0) return;
    vertices[0]!.curve = curve;

    let startIndex = 0;
    let endIndex = 0;
    while (++endIndex < vertices.length) {
      if (!equal(vertices[endIndex]!.position, vertices[endIndex - 1]!.position)) continue;
      // Stable's Catmull sliders are a single stretch; only a duplicate of the head is dropped.
      if (curve.type === 'C' && endIndex > 1 && !lazerFormat) continue;
      // A duplicate that ends the segment stays part of the current stretch.
      if (endIndex === vertices.length - 1) continue;

      vertices[endIndex - 1]!.curve = curve;
      for (let i = startIndex; i < endIndex; i++) result.push(vertices[i]!);
      startIndex = endIndex + 1;
    }
    for (let i = startIndex; i < endIndex; i++) result.push(vertices[i]!);
  });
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

function calculateSubPath(vertices: readonly Vec2[], { type, degree }: CurveType): SubPath {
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
  const points =
    degree === undefined
      ? bezierToPiecewiseLinear(vertices)
      : bSplineToPiecewiseLinear(vertices, degree);
  return { points, optimisedLength: 0 };
}

/**
 * Builds the path of a slider. Throws `BeatmapTooLargeError` for one that is too large by itself.
 *
 * @param segments The curve, its control points relative to the head; those of the first segment start with the head itself at (0, 0).
 * @param expectedLength Declared length in osu! pixels; null (or 0) to use the curve's own length.
 * @param lazerFormat Whether the curve is from one of lazer's own formats (v128 on).
 */
export function createSliderPath(
  segments: readonly SliderCurveSegment[],
  expectedLength: number | null,
  lazerFormat: boolean,
): SliderPath {
  const control = toControlPoints(segments, lazerFormat);
  const points: Vec2[] = [];
  let optimisedLength = 0;
  const arcs: (CircularArc | undefined)[] = [];

  let start = 0;
  for (let i = 0; i < control.length; i++) {
    if (control[i]!.curve === null && i < control.length - 1) continue;

    const vertices = control.slice(start, i + 1).map((point) => point.position);
    const curve = control[start]!.curve ?? { type: 'L' };
    if (vertices.length === 1) {
      points.push(vertices[0]!);
    } else if (vertices.length > 1) {
      const sub = calculateSubPath(vertices, curve);
      arcs.push(sub.arc);
      optimisedLength += sub.optimisedLength;
      // The segment starts where the previous one ended; do not repeat that vertex.
      const skipFirst =
        points.length > 0 && sub.points.length > 0 && equal(points.at(-1)!, sub.points[0]!);
      for (let j = skipFirst ? 1 : 0; j < sub.points.length; j++) points.push(sub.points[j]!);
      checkPathSize(points.length);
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
  return partitionPoint(lengths.length, (index) => lengths[index]! < d);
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

  return (
    angleOfNearestPiece(points, segment, MIN_DIRECTED_PIECE) ??
    // The whole path is tiny: its longer pieces still tell the direction.
    angleOfNearestPiece(points, segment, longestPiece(points) / 2) ??
    0
  );
}

/** Direction of the piece nearest to `segment` that is longer than `minLength`, or null. */
function angleOfNearestPiece(
  points: readonly Vec2[],
  segment: number,
  minLength: number,
): number | null {
  for (let offset = 0; offset < points.length; offset++) {
    for (const s of [segment + offset, segment - offset]) {
      if (s < 0 || s > points.length - 2) continue;
      const from = points[s]!;
      const to = points[s + 1]!;
      if (distance(from, to) > minLength) return Math.atan2(to.y - from.y, to.x - from.x);
    }
  }
  return null;
}

function longestPiece(points: readonly Vec2[]): number {
  let longest = 0;
  for (let i = 1; i < points.length; i++) {
    longest = Math.max(longest, distance(points[i - 1]!, points[i]!));
  }
  return longest;
}
