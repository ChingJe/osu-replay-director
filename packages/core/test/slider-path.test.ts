import { describe, expect, it } from 'vitest';
import { createSliderPath, pathAngleAt, pathPositionAt } from '../src/objects/slider-path.ts';
import type { SliderPath } from '../src/objects/slider-path.ts';
import type { SliderCurveSegment, SliderCurveType } from '../src/beatmap/types.ts';
import type { Vec2 } from '../src/types.ts';

function v(x: number, y: number): Vec2 {
  return { x, y };
}

/** The path of a curve of one type, as every format before v128 has it. */
function singlePath(type: SliderCurveType, points: Vec2[], length: number | null): SliderPath {
  return createSliderPath([{ type, points }], length, false);
}

/** Sum of the polyline's segment lengths. */
function polylineLength(path: SliderPath): number {
  let total = 0;
  for (let i = 1; i < path.points.length; i++) {
    total += Math.hypot(
      path.points[i]!.x - path.points[i - 1]!.x,
      path.points[i]!.y - path.points[i - 1]!.y,
    );
  }
  return total;
}

function expectPoint(actual: Vec2, x: number, y: number, digits = 6): void {
  expect(actual.x).toBeCloseTo(x, digits);
  expect(actual.y).toBeCloseTo(y, digits);
}

describe('linear paths', () => {
  it('keeps the control points as vertices', () => {
    const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 50)], null);
    expect(path.points).toEqual([v(0, 0), v(100, 0), v(100, 50)]);
    expect(path.cumulativeLength).toEqual([0, 100, 150]);
    expect(path.length).toBe(150);
    expect(path.calculatedLength).toBe(150);
  });

  it('uses the curve length when the declared length is 0', () => {
    expect(singlePath('L', [v(0, 0), v(30, 40)], 0).length).toBe(50);
  });

  it('truncates to a shorter declared length', () => {
    const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 50)], 120);
    expect(path.length).toBe(120);
    expect(path.calculatedLength).toBe(150);
    expect(path.points).toHaveLength(3);
    expectPoint(path.points[2]!, 100, 20);
    expect(path.cumulativeLength).toEqual([0, 100, 120]);
  });

  it('drops whole segments beyond the declared length', () => {
    const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 50)], 40);
    expect(path.points).toHaveLength(2);
    expectPoint(path.points[1]!, 40, 0);
    expect(path.length).toBe(40);
  });

  it('drops the vertex when the declared length ends exactly on it', () => {
    const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 50)], 100);
    expect(path.points).toHaveLength(2);
    expectPoint(path.points[1]!, 100, 0);
    expect(path.length).toBe(100);
  });

  it('extends along the last direction for a longer declared length', () => {
    const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 50)], 200);
    expect(path.length).toBe(200);
    expect(path.points).toHaveLength(3);
    expectPoint(path.points[2]!, 100, 100);
    expect(polylineLength(path)).toBeCloseTo(200, 9);
  });

  it('does not extend when the last two points coincide', () => {
    const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 0)], 150);
    expect(path.length).toBe(100);
    expectPoint(pathPositionAt(path, 1), 100, 0);
  });

  it('copes with a slider that has no extent at all', () => {
    const path = singlePath('L', [v(0, 0), v(0, 0)], 100);
    expect(path.length).toBe(0);
    expect(pathPositionAt(path, 0.5)).toEqual(v(0, 0));
    expect(pathAngleAt(path, 0.5)).toBe(0);
  });

  it('copes with only the head as a control point', () => {
    const path = singlePath('L', [v(0, 0)], 100);
    expect(path.points).toEqual([v(0, 0)]);
    expect(path.length).toBe(0);
  });
});

describe('perfect-circle paths', () => {
  // Half circle of radius 100 around (100, 0), bulging towards +y.
  const half = [v(0, 0), v(100, 100), v(200, 0)];

  it('approximates the arc length within tolerance', () => {
    const path = singlePath('P', half, null);
    expect(path.calculatedLength).toBeGreaterThan(Math.PI * 100 - 0.5);
    expect(path.calculatedLength).toBeLessThanOrEqual(Math.PI * 100);
    expect(path.points.length).toBeGreaterThan(10);
  });

  it('starts and ends on the outer control points', () => {
    const path = singlePath('P', half, null);
    expectPoint(path.points[0]!, 0, 0);
    expectPoint(path.points.at(-1)!, 200, 0);
  });

  it('keeps every vertex on the circle', () => {
    const path = singlePath('P', half, null);
    for (const point of path.points) {
      expect(Math.hypot(point.x - 100, point.y)).toBeCloseTo(100, 6);
      expect(point.y).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('passes through the middle control point', () => {
    const path = singlePath('P', half, null);
    // The polyline may cut the corner by up to the approximation tolerance of 0.1 px.
    const middle = pathPositionAt(path, 0.5);
    expect(Math.abs(middle.x - 100)).toBeLessThan(0.11);
    expect(Math.abs(middle.y - 100)).toBeLessThan(0.11);
  });

  it('goes round the other way when the middle point is on the other side', () => {
    const path = singlePath('P', [v(0, 0), v(100, -100), v(200, 0)], null);
    const middle = pathPositionAt(path, 0.5);
    expect(Math.abs(middle.y + 100)).toBeLessThan(0.11);
    expectPoint(path.points.at(-1)!, 200, 0);
  });

  it('takes the long way round when the middle point demands it', () => {
    // Three quarters of the circle around (0, 100): from (0,0) via (0,200) to (-100,100).
    const path = singlePath('P', [v(0, 0), v(0, 200), v(-100, 100)], null);
    expect(path.calculatedLength).toBeCloseTo(1.5 * Math.PI * 100, 0);
    expectPoint(path.points.at(-1)!, -100, 100);
  });

  it('truncates to the declared length along the arc', () => {
    const quarter = (Math.PI * 100) / 2;
    const path = singlePath('P', half, quarter);
    expect(path.length).toBe(quarter);
    const end = pathPositionAt(path, 1);
    expect(end.x).toBeCloseTo(100, 0);
    expect(end.y).toBeCloseTo(100, 0);
  });

  it('extends tangentially beyond the arc', () => {
    const path = singlePath('P', half, Math.PI * 100 + 50);
    const end = pathPositionAt(path, 1);
    // The arc arrives at (200, 0) heading towards -y.
    // The last polyline segment is a chord, so it deviates slightly from the tangent.
    expect(Math.abs(end.x - 200)).toBeLessThan(3);
    expect(Math.abs(end.y + 50)).toBeLessThan(1);
  });

  it('becomes a straight line when the three points are collinear', () => {
    const path = singlePath('P', [v(0, 0), v(50, 50), v(100, 100)], null);
    expect(path.points).toEqual([v(0, 0), v(50, 50), v(100, 100)]);
    expect(path.length).toBeCloseTo(Math.hypot(100, 100), 9);
  });

  it('becomes a bezier with a point count other than three', () => {
    const four = [v(0, 0), v(0, 100), v(100, 100), v(100, 0)];
    const asPerfect = singlePath('P', four, null);
    const asBezier = singlePath('B', four, null);
    expect(asPerfect.points).toEqual(asBezier.points);

    const two = singlePath('P', [v(0, 0), v(100, 0)], null);
    expect(two.points).toEqual([v(0, 0), v(100, 0)]);
  });
});

describe('the arc of a perfect-circle path', () => {
  const P = (points: Vec2[]): SliderPath => singlePath('P', [{ x: 0, y: 0 }, ...points], null);

  it('is given for one arc', () => {
    // A half circle of radius 100 around (100, 0), clockwise on screen over the top.
    const arc = P([
      { x: 100, y: -100 },
      { x: 200, y: 0 },
    ]).arc!;
    expect(arc.centre.x).toBeCloseTo(100, 9);
    expect(arc.centre.y).toBeCloseTo(0, 9);
    expect(arc.radius).toBeCloseTo(100, 9);
    expect(arc.thetaRange).toBeCloseTo(Math.PI, 9);
  });

  it('is absent for collinear points and other curves', () => {
    expect(
      P([
        { x: 50, y: 0 },
        { x: 100, y: 0 },
      ]).arc,
    ).toBeUndefined();
    expect(
      singlePath(
        'B',
        [
          { x: 0, y: 0 },
          { x: 50, y: 50 },
          { x: 100, y: 0 },
        ],
        null,
      ).arc,
    ).toBeUndefined();
    expect(
      singlePath(
        'L',
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        null,
      ).arc,
    ).toBeUndefined();
  });
});

describe('bezier paths', () => {
  function quadratic(p0: Vec2, p1: Vec2, p2: Vec2, t: number): Vec2 {
    const u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    };
  }

  const control = [v(0, 0), v(100, 100), v(200, 0)] as const;

  /** Reference length from a very fine sampling of the exact curve. */
  function referenceLength(): number {
    let total = 0;
    let previous = quadratic(control[0], control[1], control[2], 0);
    for (let i = 1; i <= 100000; i++) {
      const point = quadratic(control[0], control[1], control[2], i / 100000);
      total += Math.hypot(point.x - previous.x, point.y - previous.y);
      previous = point;
    }
    return total;
  }

  it('is a straight line for two control points', () => {
    const path = singlePath('B', [v(0, 0), v(60, 80)], null);
    expect(path.points).toEqual([v(0, 0), v(60, 80)]);
    expect(path.length).toBe(100);
  });

  it('approximates a quadratic curve closely', () => {
    const path = singlePath('B', [...control], null);
    expectPoint(path.points[0]!, 0, 0);
    expectPoint(path.points.at(-1)!, 200, 0);
    expect(path.calculatedLength).toBeCloseTo(referenceLength(), 0);
    expect(Math.abs(path.calculatedLength - referenceLength())).toBeLessThan(0.2);
    // The apex of the curve is at t = 0.5: (100, 50).
    const top = Math.max(...path.points.map((point) => point.y));
    expect(top).toBeCloseTo(50, 0);
    expect(top).toBeLessThanOrEqual(50 + 1e-9);
  });

  it('keeps vertices in curve order', () => {
    const path = singlePath('B', [...control], null);
    for (let i = 1; i < path.points.length; i++) {
      expect(path.points[i]!.x).toBeGreaterThan(path.points[i - 1]!.x);
    }
  });

  it('treats a repeated control point as a segment boundary', () => {
    const path = singlePath('B', [v(0, 0), v(100, 0), v(100, 0), v(100, 100)], null);
    // Two straight segments with a sharp corner instead of one smooth curve.
    expect(path.points).toEqual([v(0, 0), v(100, 0), v(100, 100)]);
    expect(path.length).toBe(200);
  });

  it('computes each segment between repeated points independently', () => {
    const path = singlePath(
      'B',
      [v(0, 0), v(100, 100), v(200, 0), v(200, 0), v(300, -100), v(400, 0)],
      null,
    );
    const single = singlePath('B', [...control], null);
    // The second segment is the first one mirrored and shifted.
    expect(path.calculatedLength).toBeCloseTo(2 * single.calculatedLength, 9);
    expect(path.points).toHaveLength(2 * single.points.length - 1);
    expect(path.points.some((point) => point.x === 200 && point.y === 0)).toBe(true);
    expectPoint(path.points.at(-1)!, 400, 0);
  });

  it('collapses a run of three identical points into one boundary', () => {
    const path = singlePath('B', [v(0, 0), v(100, 0), v(100, 0), v(100, 0), v(100, 100)], null);
    expect(path.points).toEqual([v(0, 0), v(100, 0), v(100, 100)]);
  });

  it('ignores a first control point that repeats the head', () => {
    const path = singlePath('B', [v(0, 0), v(0, 0), v(100, 100), v(200, 0)], null);
    const plain = singlePath('B', [...control], null);
    expect(path.points).toEqual(plain.points);
  });

  it('keeps a repeated point at the very end inside the last segment', () => {
    const path = singlePath('B', [v(0, 0), v(100, 100), v(200, 0), v(200, 0)], null);
    // A cubic with a doubled end point, not a quadratic followed by nothing.
    const quadraticPath = singlePath('B', [...control], null);
    expect(path.calculatedLength).not.toBeCloseTo(quadraticPath.calculatedLength, 1);
    expectPoint(path.points.at(-1)!, 200, 0);
  });

  it('splits linear sliders at repeated points too', () => {
    const path = singlePath('L', [v(0, 0), v(50, 0), v(50, 0), v(50, 50)], null);
    expect(path.points).toEqual([v(0, 0), v(50, 0), v(50, 50)]);
  });

  it('handles a high-degree curve', () => {
    const points = Array.from({ length: 30 }, (_, i) => v(i * 10, i % 2 === 0 ? 0 : 40));
    const path = singlePath('B', points, null);
    expectPoint(path.points[0]!, 0, 0);
    expectPoint(path.points.at(-1)!, 290, 40);
    for (const point of path.points) {
      expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
    }
    expect(path.calculatedLength).toBeGreaterThan(290);
  });
});

describe('catmull paths', () => {
  const control = [v(0, 0), v(100, 50), v(200, 0), v(300, 80)];

  it('passes through every control point', () => {
    const path = singlePath('C', control, null);
    for (const target of control) {
      const nearest = Math.min(
        ...path.points.map((point) => Math.hypot(point.x - target.x, point.y - target.y)),
      );
      expect(nearest).toBeLessThan(1e-6);
    }
    expectPoint(path.points[0]!, 0, 0);
    expectPoint(path.points.at(-1)!, 300, 80);
  });

  it('is at least as long as the polygon through its control points', () => {
    const path = singlePath('C', control, null);
    const polygon = Math.hypot(100, 50) + Math.hypot(100, 50) + Math.hypot(100, 80);
    expect(path.calculatedLength).toBeGreaterThan(polygon);
    expect(path.calculatedLength).toBeLessThan(polygon * 1.2);
  });

  it('fits the declared length', () => {
    const path = singlePath('C', control, 150);
    expect(path.length).toBe(150);
    expect(path.cumulativeLength.at(-1)).toBe(150);
  });

  it('does not split at repeated points', () => {
    const path = singlePath('C', [v(0, 0), v(100, 0), v(100, 0), v(200, 100)], null);
    expectPoint(path.points.at(-1)!, 200, 100);
    expect(path.calculatedLength).toBeGreaterThan(Math.hypot(100, 0) + Math.hypot(100, 100) - 1);
  });
});

describe('pathPositionAt', () => {
  const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 100)], null);

  it('interpolates by distance, not by vertex index', () => {
    expectPoint(pathPositionAt(path, 0), 0, 0);
    expectPoint(pathPositionAt(path, 0.25), 50, 0);
    expectPoint(pathPositionAt(path, 0.5), 100, 0);
    expectPoint(pathPositionAt(path, 0.75), 100, 50);
    expectPoint(pathPositionAt(path, 1), 100, 100);
  });

  it('clamps progress to 0..1', () => {
    expectPoint(pathPositionAt(path, -1), 0, 0);
    expectPoint(pathPositionAt(path, 2), 100, 100);
  });

  it('moves at constant speed along a curve', () => {
    const arc = singlePath('P', [v(0, 0), v(100, 100), v(200, 0)], null);
    let previous = pathPositionAt(arc, 0);
    for (let i = 1; i <= 20; i++) {
      const current = pathPositionAt(arc, i / 20);
      const step = Math.hypot(current.x - previous.x, current.y - previous.y);
      expect(step).toBeCloseTo(arc.length / 20, 0);
      previous = current;
    }
  });
});

describe('pathAngleAt', () => {
  const path = singlePath('L', [v(0, 0), v(100, 0), v(100, 100)], null);

  it('gives the direction of travel of the segment under the point', () => {
    expect(pathAngleAt(path, 0)).toBeCloseTo(0, 10);
    expect(pathAngleAt(path, 0.25)).toBeCloseTo(0, 10);
    expect(pathAngleAt(path, 0.75)).toBeCloseTo(Math.PI / 2, 10);
    expect(pathAngleAt(path, 1)).toBeCloseTo(Math.PI / 2, 10);
  });

  it('follows the tangent of an arc', () => {
    const arc = singlePath('P', [v(0, 0), v(100, 100), v(200, 0)], null);
    // Leaves (0,0) heading +y, crosses the top heading +x, arrives heading -y.
    // Chords deviate from the tangent by up to half the angular step.
    expect(Math.abs(pathAngleAt(arc, 0) - Math.PI / 2)).toBeLessThan(0.06);
    expect(Math.abs(pathAngleAt(arc, 0.5))).toBeLessThan(0.06);
    expect(Math.abs(pathAngleAt(arc, 1) + Math.PI / 2)).toBeLessThan(0.06);
  });

  it('skips zero-length segments', () => {
    const withDuplicateEnd = singlePath('L', [v(0, 0), v(0, 80), v(0, 80)], null);
    expect(pathAngleAt(withDuplicateEnd, 1)).toBeCloseTo(Math.PI / 2, 10);
  });

  describe('at the ends of a path', () => {
    const paths: [string, SliderCurveSegment[], number | null][] = [
      ['an arc', [{ type: 'P', points: [v(0, 0), v(41, -13), v(57, 30)] }], null],
      ['a trimmed arc', [{ type: 'P', points: [v(0, 0), v(-35, 22), v(-12, 61)] }], 70],
      ['an extended arc', [{ type: 'P', points: [v(0, 0), v(23, 47), v(68, 39)] }], 130],
      ['a bezier', [{ type: 'B', points: [v(0, 0), v(60, 80), v(140, -20)] }], null],
      ['a line', [{ type: 'L', points: [v(0, 0), v(-70, 40)] }], 50],
      [
        'a line into an arc',
        [
          { type: 'L', points: [v(0, 0)] },
          { type: 'P', points: [v(40, 0), v(81, -13), v(97, 30)] },
        ],
        null,
      ],
      [
        'joined curves',
        [
          { type: 'P', points: [v(0, 0), v(41, -13)] },
          { type: 'B', points: [v(57, 30), v(90, 70), v(130, 20)] },
        ],
        null,
      ],
    ];

    /** The angle from the point at `progress` to the point just beyond it. */
    function chordAngle(path: SliderPath, progress: number): number {
      const from = pathPositionAt(path, progress);
      const to = pathPositionAt(path, progress + 0.01 / path.length);
      return Math.atan2(to.y - from.y, to.x - from.x);
    }

    it.each(paths)(
      'follows %s as it leaves the head and reaches the end',
      (_, segments, length) => {
        const path = createSliderPath(segments, length, false);
        expect(pathAngleAt(path, 0)).toBeCloseTo(chordAngle(path, 0), 6);
        expect(pathAngleAt(path, 1)).toBeCloseTo(chordAngle(path, 1 - 0.01 / path.length), 6);
      },
    );
  });

  it.each([1e-4, 1e-7])('has a direction on a slider only %s px long', (length) => {
    const arc = singlePath('P', [v(0, 0), v(41, -13), v(57, 30)], length);
    const whole = singlePath('P', [v(0, 0), v(41, -13), v(57, 30)], null);
    expect(pathAngleAt(arc, 0)).toBeCloseTo(pathAngleAt(whole, 0), 6);
    expect(pathAngleAt(arc, 1)).toBeCloseTo(pathAngleAt(whole, 0), 6);
  });
});
