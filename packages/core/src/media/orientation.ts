/**
 * Turns the matrix of a video track (ISO/IEC 14496-12: nine numbers, of which four, `a b c d`,
 * place the picture; a point `(x, y)` of the stored picture is shown at `(a x + c y, b x + d y)`)
 * into an {@link Orientation}. Only the eight turns and mirrors that keep every pixel whole are
 * taken; a matrix that turns by another angle or scales is reported as unsupported.
 */

import type { Orientation } from './facts.ts';

/** The matrix `[a, b, c, d]` of each orientation. */
const MATRICES: readonly (readonly [number, number, number, number])[] = [
  [1, 0, 0, 1],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [1, 0, 0, -1],
  [0, 1, 1, 0],
  [0, 1, -1, 0],
  [0, -1, -1, 0],
  [0, -1, 1, 0],
];

/** How close to a whole number an entry of the matrix must be. */
const TOLERANCE = 0.01;

/**
 * The orientation a matrix `[a, b, c, d]` stands for; null when it turns by another angle or
 * scales.
 */
export function orientationOfMatrix(
  matrix: readonly [number, number, number, number],
): Orientation | null {
  const found = MATRICES.findIndex((candidate) =>
    candidate.every((value, index) => Math.abs(value - matrix[index]!) < TOLERANCE),
  );
  return found < 0 ? null : (found as Orientation);
}

/** The matrix of the product `first` then `second` (the first applied to a point, then the second). */
export function multiplyMatrices(
  first: readonly [number, number, number, number],
  second: readonly [number, number, number, number],
): [number, number, number, number] {
  const [a1, b1, c1, d1] = first;
  const [a2, b2, c2, d2] = second;
  return [a1 * a2 + b1 * c2, a1 * b2 + b1 * d2, c1 * a2 + d1 * c2, c1 * b2 + d1 * d2];
}

/** Whether the pictures of an orientation are shown with width and height swapped. */
export function swapsSides(orientation: Orientation): boolean {
  return orientation >= 4;
}
