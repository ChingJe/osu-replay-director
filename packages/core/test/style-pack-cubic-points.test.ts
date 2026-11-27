/** The curve helper of the built-in packs: a cubic Bézier sampled into points. */
import { describe, expect, it } from 'vitest';
import { cubicPoints } from '../src/style-packs/builtin/shared.ts';

describe('cubicPoints', () => {
  it('starts and ends on the end points, with one more point than segments', () => {
    const points = cubicPoints([0, 0], [10, 0], [20, 40], [30, 40], 6);
    expect(points).toHaveLength(7);
    expect(points[0]).toEqual([0, 0]);
    expect(points[6]).toEqual([30, 40]);
  });

  it('gives the end points alone for one segment', () => {
    expect(cubicPoints([1, 2], [5, 5], [6, 6], [9, 8], 1)).toEqual([
      [1, 2],
      [9, 8],
    ]);
  });

  it('passes through the middle of a symmetric curve, at the average of its points', () => {
    // At t = 1/2 the weights are 1/8, 3/8, 3/8, 1/8: for these points x = 15 and y = 20.
    const points = cubicPoints([0, 0], [10, 0], [20, 40], [30, 40], 2);
    expect(points[1]).toEqual([15, 20]);
  });

  it('is a straight line, evenly spaced, when the control points are on it', () => {
    const points = cubicPoints([0, 0], [10, 0], [20, 0], [30, 0], 3);
    expect(points).toEqual([
      [0, 0],
      [10, 0],
      [20, 0],
      [30, 0],
    ]);
  });

  it('leans towards its control points: the first step goes the way of the first handle', () => {
    const [, second] = cubicPoints([0, 0], [0, 30], [40, 40], [40, 0], 24);
    expect(second![1]).toBeGreaterThan(second![0]);
  });

  it('rounds each coordinate to a hundredth', () => {
    const points = cubicPoints([0, 0], [0, 0], [0, 0], [1, 1], 3);
    // t = 1/3: x = y = t^3 = 0.037037…
    expect(points[1]).toEqual([0.04, 0.04]);
  });
});
