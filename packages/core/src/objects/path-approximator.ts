/**
 * Piecewise-linear approximation of slider curves.
 *
 * Ported from osu!framework's `PathApproximator` and `CircularArcProperties`
 * (Copyright (c) ppy Pty Ltd, MIT Licence), which reproduce the curves of
 * osu! stable. The original works in single precision; this port uses doubles.
 */

import { checkPathSize } from './slider-limit.ts';
import type { Vec2 } from '../types.ts';

const BEZIER_TOLERANCE = 0.25;
/** Number of pieces generated for each pair of neighbouring Catmull control points. */
export const CATMULL_DETAIL = 50;
const CIRCULAR_ARC_TOLERANCE = 0.1;
/** Tolerance of osu!framework's single-precision `Precision.AlmostEquals`. */
const FLOAT_EPSILON = 1e-3;

function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

function midpoint(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * True when three points lie (almost) on one line, in which case no circle can
 * be fitted through them.
 */
export function isCollinear(a: Vec2, b: Vec2, c: Vec2): boolean {
  return Math.abs((b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y)) <= FLOAT_EPSILON;
}

/**
 * True when no interior control point bends the control polygon by more than
 * the tolerance, i.e. the polygon is a good enough stand-in for the curve.
 */
function bezierIsFlatEnough(points: readonly Vec2[]): boolean {
  for (let i = 1; i < points.length - 1; i++) {
    const dx = points[i - 1]!.x - 2 * points[i]!.x + points[i + 1]!.x;
    const dy = points[i - 1]!.y - 2 * points[i]!.y + points[i + 1]!.y;
    if (dx * dx + dy * dy > BEZIER_TOLERANCE * BEZIER_TOLERANCE * 4) return false;
  }
  return true;
}

/** Splits a bezier curve at t = 0.5 into two curves with the same number of control points. */
function bezierSubdivide(points: readonly Vec2[], left: Vec2[], right: Vec2[]): void {
  const count = points.length;
  const midpoints = points.slice();
  for (let i = 0; i < count; i++) {
    left[i] = midpoints[0]!;
    right[count - i - 1] = midpoints[count - i - 1]!;
    for (let j = 0; j < count - i - 1; j++) {
      midpoints[j] = midpoint(midpoints[j]!, midpoints[j + 1]!);
    }
  }
}

/**
 * Appends a piecewise-linear approximation of an already flat bezier curve,
 * using as many points as it has control points (minus the last, which the
 * following curve contributes).
 */
function bezierApproximate(points: readonly Vec2[], output: Vec2[]): void {
  const count = points.length;
  const left: Vec2[] = new Array<Vec2>(count);
  const right: Vec2[] = new Array<Vec2>(count);
  bezierSubdivide(points, left, right);

  // Both halves joined: 2 * count - 1 control points.
  const joined = left.concat(right.slice(1));

  output.push(points[0]!);
  for (let i = 1; i < count - 1; i++) {
    const index = 2 * i;
    const a = joined[index - 1]!;
    const b = joined[index]!;
    const c = joined[index + 1]!;
    output.push({ x: 0.25 * (a.x + 2 * b.x + c.x), y: 0.25 * (a.y + 2 * b.y + c.y) });
  }
}

/**
 * Appends an approximation of a single bezier curve of degree `points.length - 1`, made by
 * adaptively subdividing it until every piece is flat, without the curve's last point.
 */
function flattenBezier(points: readonly Vec2[], output: Vec2[]): void {
  const count = points.length;
  // Explicit stack instead of recursion: curves that still need subdividing.
  const toFlatten: Vec2[][] = [points.slice()];

  while (toFlatten.length > 0) {
    const parent = toFlatten.pop()!;
    if (bezierIsFlatEnough(parent)) {
      bezierApproximate(parent, output);
      checkPathSize(output.length);
      continue;
    }
    const left: Vec2[] = new Array<Vec2>(count);
    const right: Vec2[] = new Array<Vec2>(count);
    bezierSubdivide(parent, left, right);
    // The left half is processed first so that output stays in curve order.
    toFlatten.push(right);
    toFlatten.push(left);
  }
}

/** Approximates a single bezier curve of degree `points.length - 1`. */
export function bezierToPiecewiseLinear(points: readonly Vec2[]): Vec2[] {
  if (points.length < 2) return points.slice();
  const output: Vec2[] = [];
  flattenBezier(points, output);
  output.push(points.at(-1)!);
  return output;
}

/**
 * Cuts a B-spline into the bezier curves between its knots, by inserting each knot until it
 * splits the curve (Boehm's algorithm). `degree` is less than `controlPoints.length - 1`.
 */
function* bSplineToBeziers(controlPoints: readonly Vec2[], degree: number): Generator<Vec2[]> {
  const points = controlPoints.slice();
  const cuts = points.length - 1 - degree;
  for (let i = 0; i < cuts; i++) yield cutBezier(points, i, cuts, degree);
  yield points.slice(cuts);
}

/** Cuts curve `i` of `cuts` off the front of the spline, whose `points` from `i` on it changes. */
function cutBezier(points: Vec2[], i: number, cuts: number, degree: number): Vec2[] {
  const bezier = [points[i]!];
  for (let j = 0; j < degree - 1; j++) {
    bezier.push(points[i + 1]!);
    for (let k = 1; k < degree - j; k++) {
      const weight = Math.min(k, cuts - i);
      const a = points[i + k]!;
      const b = points[i + k + 1]!;
      points[i + k] = {
        x: (weight * a.x + b.x) / (weight + 1),
        y: (weight * a.y + b.y) / (weight + 1),
      };
    }
  }
  bezier.push(points[i + 1]!);
  return bezier;
}

/** Approximates a B-spline; with too few points for its degree it is a single bezier curve. */
export function bSplineToPiecewiseLinear(points: readonly Vec2[], degree: number): Vec2[] {
  if (degree >= points.length - 1) return bezierToPiecewiseLinear(points);
  const output: Vec2[] = [];
  for (const bezier of bSplineToBeziers(points, degree)) {
    flattenBezier(bezier, output);
  }
  output.push(points.at(-1)!);
  return output;
}

function catmullFindPoint(v1: Vec2, v2: Vec2, v3: Vec2, v4: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t * t2;
  return {
    x:
      0.5 *
      (2 * v2.x +
        (-v1.x + v3.x) * t +
        (2 * v1.x - 5 * v2.x + 4 * v3.x - v4.x) * t2 +
        (-v1.x + 3 * v2.x - 3 * v3.x + v4.x) * t3),
    y:
      0.5 *
      (2 * v2.y +
        (-v1.y + v3.y) * t +
        (2 * v1.y - 5 * v2.y + 4 * v3.y - v4.y) * t2 +
        (-v1.y + 3 * v2.y - 3 * v3.y + v4.y) * t3),
  };
}

/**
 * Approximates a Catmull-Rom spline through the control points. Every piece
 * contributes its start and end point, so the result has
 * `(points.length - 1) * CATMULL_DETAIL * 2` vertices with interior duplicates.
 */
export function catmullToPiecewiseLinear(points: readonly Vec2[]): Vec2[] {
  checkPathSize((points.length - 1) * CATMULL_DETAIL * 2);
  const result: Vec2[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const v1 = i > 0 ? points[i - 1]! : points[i]!;
    const v2 = points[i]!;
    const v3 = points[i + 1]!;
    const v4 = i < points.length - 2 ? points[i + 2]! : { x: 2 * v3.x - v2.x, y: 2 * v3.y - v2.y };

    for (let c = 0; c < CATMULL_DETAIL; c++) {
      result.push(catmullFindPoint(v1, v2, v3, v4, c / CATMULL_DETAIL));
      result.push(catmullFindPoint(v1, v2, v3, v4, (c + 1) / CATMULL_DETAIL));
    }
  }
  return result;
}

export interface CircularArc {
  centre: Vec2;
  radius: number;
  /** Angle of the first point as seen from the centre, in radians. */
  thetaStart: number;
  /** Angle swept from the first to the last point, always positive. */
  thetaRange: number;
  /** 1 when the angle increases along the arc, -1 when it decreases. */
  direction: number;
}

/**
 * The circular arc that starts at `a`, passes through `b` and ends at `c`, or
 * null when the points are collinear.
 */
export function circularArcProperties(a: Vec2, b: Vec2, c: Vec2): CircularArc | null {
  if (isCollinear(a, b, c)) return null;

  // Circumcentre in Cartesian coordinates.
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const aSq = a.x * a.x + a.y * a.y;
  const bSq = b.x * b.x + b.y * b.y;
  const cSq = c.x * c.x + c.y * c.y;
  const centre = {
    x: (aSq * (b.y - c.y) + bSq * (c.y - a.y) + cSq * (a.y - b.y)) / d,
    y: (aSq * (c.x - b.x) + bSq * (a.x - c.x) + cSq * (b.x - a.x)) / d,
  };

  const dA = { x: a.x - centre.x, y: a.y - centre.y };
  const dC = { x: c.x - centre.x, y: c.y - centre.y };
  const radius = Math.hypot(dA.x, dA.y);

  const thetaStart = Math.atan2(dA.y, dA.x);
  let thetaEnd = Math.atan2(dC.y, dC.x);
  while (thetaEnd < thetaStart) thetaEnd += 2 * Math.PI;

  let direction = 1;
  let thetaRange = thetaEnd - thetaStart;

  // Which way round to go depends on the side of the chord a-c that b lies on.
  const orthoX = c.y - a.y;
  const orthoY = -(c.x - a.x);
  if (orthoX * (b.x - a.x) + orthoY * (b.y - a.y) < 0) {
    direction = -1;
    thetaRange = 2 * Math.PI - thetaRange;
  }

  return { centre, radius, thetaStart, thetaRange, direction };
}

/**
 * Number of vertices needed for the polyline to stay within the tolerance of
 * the true arc.
 */
export function circularArcPointCount(arc: CircularArc): number {
  if (2 * arc.radius <= CIRCULAR_ARC_TOLERANCE) return 2;
  const step = 2 * Math.acos(1 - CIRCULAR_ARC_TOLERANCE / arc.radius);
  return Math.max(2, Math.ceil(arc.thetaRange / step));
}

export function circularArcToPiecewiseLinear(arc: CircularArc): Vec2[] {
  const count = circularArcPointCount(arc);
  const output: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const fraction = i / (count - 1);
    const theta = arc.thetaStart + arc.direction * fraction * arc.thetaRange;
    output.push(
      add(arc.centre, { x: Math.cos(theta) * arc.radius, y: Math.sin(theta) * arc.radius }),
    );
  }
  return output;
}
