/**
 * A polygon built from a list can be cut at an x (`untilX`) and have points put before and after
 * the list's own (`before`, `after`), which may read the first and last point left: the area
 * under a curve up to where the play is.
 */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-pack/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

/** Three sections at x 10, 20, 30, drawn at y 40, 30, 35. */
const STRAINS = [
  { x: 0.1, aim: 0.5, speed: 0, total: 0.5 },
  { x: 0.2, aim: 1, speed: 0, total: 1 },
  { x: 0.3, aim: 0.75, speed: 0, total: 0.75 },
];
const FOLLOWS = { pointX: 'item.x * 100', pointY: '50 - item.aim * 20' };

/** The points of the one polygon of a strain graph pack with `polygon`, for the cut `untilX`. */
function pointsOf(
  polygon: Record<string, unknown>,
  until: number,
  strains = STRAINS,
): number[] | null {
  const manifest = packWith(
    {
      root: [{ type: 'polygon', each: 'strains', ...FOLLOWS, untilX: 'var(--until)', ...polygon }],
      params: [
        { key: 'until', kind: 'number', label: 'Until', default: 0, min: -100, max: 100, step: 1 },
      ],
    },
    'strainGraph',
  );
  const nodes = frameOf(manifest, { values: { strains }, params: { until } });
  return nodes.length === 0 ? null : [...only(nodes, 'polygon').points];
}

const AREA = {
  before: [
    [0, 50],
    [0, 'first.y'],
  ],
  after: [
    ['var(--until)', 'last.y'],
    ['var(--until)', 50],
  ],
};

function errorsOf(polygon: Record<string, unknown>): string[] {
  const result = validateStylePack(
    {
      ...minimalPack(),
      type: 'strainGraph',
      id: 'test:strainGraph.cut',
      params: [
        { key: 'until', kind: 'number', label: 'Until', default: 0, min: -100, max: 100, step: 1 },
      ],
      root: [polygon],
    },
    ['style.json'],
  );
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('a polygon cut at untilX', () => {
  it('keeps the points up to untilX and adds the point where the line crosses it', () => {
    // Between (10, 40) and (20, 30): at x = 15 the line is at 35.
    expect(pointsOf({}, 15)).toEqual([10, 40, 15, 35]);
    expect(pointsOf({}, 25)).toEqual([10, 40, 20, 30, 25, 32.5]);
  });

  it('keeps every point when untilX is beyond the last one', () => {
    expect(pointsOf({}, 100)).toEqual([10, 40, 20, 30, 30, 35]);
  });

  it('cuts exactly on a point: that point stays and ends the line, with no point repeated', () => {
    expect(pointsOf({}, 20)).toEqual([10, 40, 20, 30]);
    // The next point is on the cut itself: it is kept and nothing follows.
    expect(pointsOf({}, 30)).toEqual([10, 40, 20, 30, 30, 35]);
  });

  it('draws nothing when untilX is before the first point', () => {
    expect(pointsOf({}, 5)).toBeNull();
    expect(pointsOf({}, -3)).toBeNull();
    expect(pointsOf({ ...AREA }, 5)).toBeNull();
  });

  it('draws nothing when untilX is not a number', () => {
    expect(pointsOf({}, Number.NaN)).toBeNull();
  });

  it('draws nothing for an empty list', () => {
    expect(pointsOf({ ...AREA }, 15, [])).toBeNull();
  });

  it('takes an untilX that is no number to be a polygon without its points', () => {
    const manifest = packWith(
      { root: [{ type: 'polygon', each: 'strains', ...FOLLOWS, untilX: 'null' }] },
      'strainGraph',
    );
    expect(frameOf(manifest, { values: { strains: STRAINS } })).toEqual([]);
  });
});

describe('a polygon with points before and after the list’s', () => {
  it('puts them around the cut points and reads the first and last of those', () => {
    expect(pointsOf({ ...AREA }, 15)).toEqual([0, 50, 0, 40, 10, 40, 15, 35, 15, 35, 15, 50]);
    expect(pointsOf({ ...AREA }, 100)).toEqual([
      ...[0, 50, 0, 40],
      ...[10, 40, 20, 30, 30, 35],
      ...[100, 35, 100, 50],
    ]);
  });

  it('works without a cut', () => {
    const manifest = packWith(
      {
        root: [{ type: 'polygon', each: 'strains', ...FOLLOWS, after: [['first.x', 'last.y']] }],
      },
      'strainGraph',
    );
    const [node] = frameOf(manifest, { values: { strains: STRAINS } });
    expect(only([node!], 'polygon').points).toEqual([10, 40, 20, 30, 30, 35, 10, 35]);
  });

  it('does not draw when a point reads a value that is not there', () => {
    expect(pointsOf({ after: [[1, 'null']] }, 100)).toBeNull();
  });
});

describe('checking the cut and the extra points', () => {
  it('accepts the area under a curve', () => {
    expect(
      errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, untilX: 'var(--until)', ...AREA }),
    ).toEqual([]);
  });

  it('allows at most 8 points each', () => {
    const nine = Array.from({ length: 9 }, () => [0, 0]);
    const found = errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, before: nine });
    expect(found).toEqual(['root[0].before: must be a list of at most 8 [x, y] points']);
    const eight = Array.from({ length: 8 }, () => [0, 0]);
    expect(errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, after: eight })).toEqual([]);
  });

  it('checks every point is a pair of numbers', () => {
    expect(errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, after: [[1]] })).toEqual([
      'root[0].after[0]: must be [x, y]',
    ]);
    expect(
      errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, after: [[1, "'a'"]] }),
    ).toHaveLength(1);
    expect(errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, untilX: "'a'" })).toHaveLength(
      1,
    );
  });

  it('is only for a polygon with each', () => {
    const fixed = {
      type: 'polygon',
      points: [
        [0, 0],
        [1, 1],
      ],
    };
    for (const name of ['untilX', 'before', 'after']) {
      const value = name === 'untilX' ? 5 : [[0, 0]];
      expect(errorsOf({ ...fixed, [name]: value })).toEqual([
        `root[0].${name}: is only used with each`,
      ]);
    }
  });

  it('lets only before and after read the first and last point', () => {
    const read = 'first.x';
    const only = { type: 'polygon', each: 'strains', ...FOLLOWS };
    expect(errorsOf({ ...only, after: [[read, 'last.y']] })).toEqual([]);
    for (const place of [{ untilX: read }, { pointY: read }, { fill: `alpha(#ffffff, ${read})` }]) {
      expect(errorsOf({ ...only, ...place })).toHaveLength(1);
    }
    expect(errorsOf({ type: 'rect', x: read, width: 1, height: 1 })).toHaveLength(1);
    expect(errorsOf({ type: 'text', text: '{last.y}' })).toHaveLength(1);
  });

  it('has no close: bottom any more', () => {
    expect(
      errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, close: 'bottom' }),
    ).toHaveLength(1);
    expect(errorsOf({ type: 'polygon', each: 'strains', ...FOLLOWS, close: 'none' })).toEqual([]);
  });
});

describe('a polygon whose stroke follows its own points', () => {
  const frame = (polygon: Record<string, unknown>, until = 100) => {
    const manifest = packWith(
      {
        root: [
          {
            type: 'polygon',
            each: 'strains',
            ...FOLLOWS,
            untilX: 'var(--until)',
            fill: '#ffffff',
            stroke: { width: 2, colour: '#ff0000' },
            ...polygon,
          },
        ],
        params: [
          {
            key: 'until',
            kind: 'number',
            label: 'Until',
            default: 0,
            min: -100,
            max: 100,
            step: 1,
          },
        ],
      },
      'strainGraph',
    );
    return only(frameOf(manifest, { values: { strains: STRAINS }, params: { until } }), 'polygon');
  };

  it('is filled along the whole outline and stroked along the list’s points alone, cut like them', () => {
    const area = frame({ ...AREA, strokePoints: true }, 15);
    expect([...area.points]).toEqual([0, 50, 0, 40, 10, 40, 15, 35, 15, 35, 15, 50]);
    expect(area.linePoints).toEqual([10, 40, 15, 35]);
    expect(area.closed).toBe(true);
  });

  it('strokes the outline as before when it is not asked for, or there is nothing added', () => {
    expect(frame({ ...AREA }, 15).linePoints).toBeUndefined();
    expect(frame({ strokePoints: true }, 15).linePoints).toBeUndefined();
    expect(frame({ ...AREA, strokePoints: false }, 15).linePoints).toBeUndefined();
  });

  it('can be switched by an expression, and is refused without a list', () => {
    expect(frame({ ...AREA, strokePoints: 'var(--until) > 12' }, 15).linePoints).toEqual([
      10, 40, 15, 35,
    ]);
    expect(frame({ ...AREA, strokePoints: 'var(--until) > 12' }, 11).linePoints).toBeUndefined();
    expect(
      errorsOf({
        type: 'polygon',
        points: [
          [0, 0],
          [10, 10],
        ],
        strokePoints: true,
        stroke: { width: 1, colour: '#ffffff' },
      }),
    ).toEqual([expect.stringContaining('strokePoints')]);
  });

  it('is refused on an open polygon, where the stroke follows the points anyway', () => {
    const open = (strokePoints: unknown): string[] =>
      errorsOf({
        type: 'polygon',
        each: 'strains',
        ...FOLLOWS,
        close: 'none',
        strokePoints,
        stroke: { width: 1, colour: '#ffffff' },
      });
    expect(open(true)).toEqual([
      'root[0].strokePoints: is only used with a closed polygon (not close: "none")',
    ]);
    expect(open('var(--until) > 12')).toHaveLength(1);
    expect(open(false)).toEqual([]);
  });
});
