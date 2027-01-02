/** Moves of a drawing: `[a, b, c, d, e, f]` takes (x, y) to (ax + cy + e, bx + dy + f). */

import type { Point } from './points.ts';

export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export const STILL: Matrix = [1, 0, 0, 1, 0, 0];

/** Does `inner` first, then `outer`. */
export const after = (outer: Matrix, inner: Matrix): Matrix => [
  outer[0] * inner[0] + outer[2] * inner[1],
  outer[1] * inner[0] + outer[3] * inner[1],
  outer[0] * inner[2] + outer[2] * inner[3],
  outer[1] * inner[2] + outer[3] * inner[3],
  outer[0] * inner[4] + outer[2] * inner[5] + outer[4],
  outer[1] * inner[4] + outer[3] * inner[5] + outer[5],
];

export const inverse = ([a, b, c, d, e, f]: Matrix): Matrix => {
  const size = a * d - b * c;
  return [d / size, -b / size, -c / size, a / size, (c * f - d * e) / size, (b * e - a * f) / size];
};

export const moved = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

export const scaled = (x: number, y = x): Matrix => [x, 0, 0, y, 0, 0];

/** Turned clockwise about the origin by `angle` degrees. */
export const turned = (angle: number): Matrix => {
  const radians = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  return [cos, sin, -sin, cos, 0, 0];
};

export const placeAt = ([a, b, c, d, e, f]: Matrix, [x, y]: Point): Point => [
  a * x + c * y + e,
  b * x + d * y + f,
];

/** How much larger a length becomes, on average over the directions. */
export const scaleOf = ([a, b, c, d]: Matrix): number => Math.sqrt(Math.abs(a * d - b * c));
