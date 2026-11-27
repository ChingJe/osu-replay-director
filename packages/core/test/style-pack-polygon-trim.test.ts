/**
 * An open, stroked polygon can be trimmed to a part of its length (`trimStart`, `trimEnd`, 0 to
 * 1 of the total length of the line), and its stroke has a `cap` and a `join`: a health bar that
 * follows a curve and shortens with the health.
 */
import { describe, expect, it } from 'vitest';
import { trimPoints } from '../src/style-packs/run/polygon-points.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

/** An L: 10 right, then 10 down (20 long, the corner at half way). */
const L = [0, 0, 10, 0, 10, 10];

describe('trimPoints', () => {
  it('returns the line as it is from 0 to 1, and beyond', () => {
    expect(trimPoints(L, 0, 1)).toEqual(L);
    expect(trimPoints(L, -3, 7)).toEqual(L);
    // A copy, not the caller's array.
    expect(trimPoints(L, 0, 1)).not.toBe(L);
  });

  it('keeps repeated points when nothing is cut', () => {
    const repeated = [0, 0, 0, 0, 5, 0, 5, 0];
    expect(trimPoints(repeated, 0, 1)).toEqual(repeated);
  });

  it('cuts the end on its segment', () => {
    expect(trimPoints(L, 0, 0.25)).toEqual([0, 0, 5, 0]);
    expect(trimPoints(L, 0, 0.75)).toEqual([0, 0, 10, 0, 10, 5]);
  });

  it('cuts the start on its segment', () => {
    expect(trimPoints(L, 0.25, 1)).toEqual([5, 0, 10, 0, 10, 10]);
    expect(trimPoints(L, 0.75, 1)).toEqual([10, 5, 10, 10]);
  });

  it('cuts both ends, with the points between kept', () => {
    expect(trimPoints(L, 0.25, 0.75)).toEqual([5, 0, 10, 0, 10, 5]);
    expect(trimPoints(L, 0.1, 0.4)).toEqual([2, 0, 8, 0]);
  });

  it('does not repeat a point when a cut falls on it', () => {
    expect(trimPoints(L, 0, 0.5)).toEqual([0, 0, 10, 0]);
    expect(trimPoints(L, 0.5, 1)).toEqual([10, 0, 10, 10]);
    expect(trimPoints(L, 0.5, 0.5 + 1e-12)).toHaveLength(4);
  });

  it('is nothing when the start is at or after the end, or a bound is not a number', () => {
    expect(trimPoints(L, 0.5, 0.5)).toBeNull();
    expect(trimPoints(L, 0.75, 0.25)).toBeNull();
    expect(trimPoints(L, 1, 1)).toBeNull();
    expect(trimPoints(L, 0, 0)).toBeNull();
    expect(trimPoints(L, 1, 2)).toBeNull();
    expect(trimPoints(L, Number.NaN, 1)).toBeNull();
    expect(trimPoints(L, 0, Number.NaN)).toBeNull();
  });

  it('holds the bounds to 0 and 1', () => {
    expect(trimPoints(L, -1, 0.25)).toEqual([0, 0, 5, 0]);
    expect(trimPoints(L, 0.75, 9)).toEqual([10, 5, 10, 10]);
  });

  it('has nothing to cut in a line with no length', () => {
    expect(trimPoints([4, 4], 0.2, 0.8)).toEqual([4, 4]);
    expect(trimPoints([4, 4, 4, 4, 4, 4], 0.2, 0.8)).toEqual([4, 4, 4, 4, 4, 4]);
    expect(trimPoints([], 0.2, 0.8)).toEqual([]);
  });

  it('steps over points that are repeated in the line', () => {
    const line = [0, 0, 0, 0, 10, 0, 10, 0, 10, 10, 10, 10];
    expect(trimPoints(line, 0, 0.25)).toEqual([0, 0, 5, 0]);
    // Points between the cuts stay as they are, repeats included.
    expect(trimPoints(line, 0.25, 0.75)).toEqual([5, 0, 10, 0, 10, 0, 10, 5]);
    expect(trimPoints(line, 0.5, 1)).toEqual([10, 0, 10, 10]);
    // The cuts come to the first and last point, whatever repeats there.
    expect(trimPoints(line, 0, 1 - 1e-9)![0]).toBe(0);
  });

  it('measures the length along the line, not across it', () => {
    // 3-4-5 segments: 5 then 5.
    const slant = [0, 0, 3, 4, 6, 8];
    expect(trimPoints(slant, 0, 0.5)).toEqual([0, 0, 3, 4]);
    expect(trimPoints(slant, 0, 0.25)).toEqual([0, 0, 1.5, 2]);
  });

  it('is the same however often it is asked, and leaves its input alone', () => {
    const input = [...L];
    const first = trimPoints(input, 0.2, 0.9);
    expect(trimPoints(input, 0.2, 0.9)).toEqual(first);
    expect(input).toEqual(L);
  });
});

const BAR = {
  type: 'polygon',
  close: 'none',
  points: [
    [0, 0],
    [100, 0],
    [100, 100],
  ],
  stroke: { width: 4, colour: '#ffffff' },
};
const TRIM_PARAMS = [
  { key: 'from', kind: 'number', label: 'From', default: 0, min: 0, max: 1, step: 0.01 },
  { key: 'to', kind: 'number', label: 'To', default: 1, min: 0, max: 1, step: 0.01 },
];

function trimmed(
  polygon: Record<string, unknown>,
  params: Record<string, number> = {},
  extra: Record<string, unknown> = {},
) {
  const manifest = packWith({ params: TRIM_PARAMS, root: [{ ...BAR, ...polygon }], ...extra });
  const nodes = frameOf(manifest, { params: { from: 0, to: 1, ...params } });
  return nodes.length === 0 ? null : only(nodes, 'polygon');
}

describe('a polygon trimmed by trimStart and trimEnd', () => {
  it('is whole by default, and by 0 and 1', () => {
    expect(trimmed({})!.points).toEqual([0, 0, 100, 0, 100, 100]);
    expect(trimmed({ trimStart: 0, trimEnd: 1 })!.points).toEqual([0, 0, 100, 0, 100, 100]);
  });

  it('follows expressions that read parameters', () => {
    const polygon = { trimStart: 'var(--from)', trimEnd: 'var(--to)' };
    expect(trimmed(polygon, { to: 0.25 })!.points).toEqual([0, 0, 50, 0]);
    expect(trimmed(polygon, { from: 0.25, to: 0.75 })!.points).toEqual([50, 0, 100, 0, 100, 50]);
  });

  it('is left out when nothing remains', () => {
    const polygon = { trimStart: 'var(--from)', trimEnd: 'var(--to)' };
    expect(trimmed(polygon, { from: 0.5, to: 0.5 })).toBeNull();
    expect(trimmed(polygon, { from: 0.8, to: 0.2 })).toBeNull();
    expect(trimmed(polygon, { from: 0, to: 0 })).toBeNull();
  });

  it('takes a bound that has no value to leave the polygon out, like any property', () => {
    expect(trimmed({ trimEnd: 'null' })).toBeNull();
  });

  it('applies to a line built from a list, after its cut and the points before and after', () => {
    const manifest = packWith(
      {
        params: TRIM_PARAMS,
        root: [
          {
            type: 'polygon',
            close: 'none',
            each: 'strains',
            pointX: 'item.x * 100',
            pointY: '0',
            untilX: '30',
            before: [[0, 0]],
            after: [['last.x', 20]],
            trimStart: 'var(--from)',
            trimEnd: 'var(--to)',
            stroke: { width: 2, colour: '#fff' },
          },
        ],
      },
      'strainGraph',
    );
    const strains = [
      { x: 0.1, aim: 0, speed: 0, total: 0 },
      { x: 0.2, aim: 0, speed: 0, total: 0 },
      { x: 0.5, aim: 0, speed: 0, total: 0 },
    ];
    // The line (0,0) (10,0) (20,0) (30,0) then (30,20): 50 long.
    const points = (from: number, to: number) =>
      only(frameOf(manifest, { values: { strains }, params: { from, to } }), 'polygon').points;
    expect(points(0, 1)).toEqual([0, 0, 10, 0, 20, 0, 30, 0, 30, 20]);
    expect(points(0, 0.5)).toEqual([0, 0, 10, 0, 20, 0, 25, 0]);
    expect(points(0.5, 1)).toEqual([25, 0, 30, 0, 30, 20]);
  });

  it('is the same however the time is reached', () => {
    const polygon = { trimEnd: 'var(--to)' };
    expect(trimmed(polygon, { to: 0.6 })).toEqual(trimmed(polygon, { to: 0.6 }));
  });

  it('can be animated', () => {
    const manifest = packWith({
      keyframes: { draw: { '0%': { trimEnd: 0.5 }, '100%': { trimEnd: 1 } } },
      root: [
        {
          ...BAR,
          trimEnd: 0.5,
          animations: [{ keyframes: 'draw', while: 'true', duration: '1000ms', easing: 'linear' }],
        },
      ],
    });
    const at = (time: number) => only(frameOf(manifest, { time }), 'polygon').points;
    expect(at(0)).toEqual([0, 0, 100, 0]);
    expect(at(500)).toEqual([0, 0, 100, 0, 100, 50]);
  });
});

describe('the cap and the join of a polygon’s stroke', () => {
  it('are left out of the frame when they are the defaults', () => {
    const stroke = trimmed({})!.stroke!;
    expect(stroke).toEqual({ width: 4, colour: expect.objectContaining({ r: 255 }) });
    expect(Object.hasOwn(stroke, 'cap')).toBe(false);
    expect(Object.hasOwn(stroke, 'join')).toBe(false);
    const explicit = trimmed({ stroke: { ...BAR.stroke, cap: 'butt', join: 'miter' } })!.stroke!;
    expect(Object.hasOwn(explicit, 'cap')).toBe(false);
    expect(Object.hasOwn(explicit, 'join')).toBe(false);
  });

  it('are on the frame when they are not', () => {
    const stroke = trimmed({ stroke: { ...BAR.stroke, cap: 'round', join: 'bevel' } })!.stroke!;
    expect(stroke).toMatchObject({ width: 4, cap: 'round', join: 'bevel' });
    expect(trimmed({ stroke: { ...BAR.stroke, cap: 'square' } })!.stroke).toMatchObject({
      cap: 'square',
    });
  });

  it('can be chosen by an enum parameter', () => {
    const manifest = packWith({
      params: [
        {
          key: 'ends',
          kind: 'enum',
          label: 'Ends',
          default: 'butt',
          choices: [
            { value: 'butt', label: 'Flat' },
            { value: 'round', label: 'Round' },
          ],
        },
      ],
      root: [{ ...BAR, stroke: { ...BAR.stroke, cap: 'var(--ends)' } }],
    });
    const cap = (ends: string) =>
      only(frameOf(manifest, { params: { ends } }), 'polygon').stroke!.cap;
    expect(cap('round')).toBe('round');
    expect(cap('butt')).toBeUndefined();
  });
});

function errorsOf(polygon: unknown, type = 'score'): string[] {
  const result = validateStylePack(
    { ...minimalPack(), type, id: `test:${type}.trim`, params: TRIM_PARAMS, root: [polygon] },
    ['style.json'],
  );
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('checking trims, caps and joins', () => {
  it('accepts a trimmed line, with numbers, expressions and caps', () => {
    expect(
      errorsOf({
        ...BAR,
        trimStart: 'var(--from)',
        trimEnd: 0.5,
        stroke: { width: 2, colour: '#fff', cap: 'round', join: 'round' },
      }),
    ).toEqual([]);
  });

  it('wants an open line with a stroke', () => {
    const closed = errorsOf({ ...BAR, close: 'path', trimEnd: 0.5 });
    expect(closed.join('\n')).toContain('only used with close: "none"');
    const unspecified: Record<string, unknown> = { ...BAR, trimEnd: 0.5 };
    delete unspecified.close;
    expect(errorsOf(unspecified).join('\n')).toContain('only used with close: "none"');
    const bare: Record<string, unknown> = { ...BAR, trimStart: 0.5 };
    delete bare.stroke;
    expect(errorsOf(bare).join('\n')).toContain('needs a stroke');
  });

  it('keeps numbers written out within 0 and 1', () => {
    expect(errorsOf({ ...BAR, trimEnd: 1.5 }).join('\n')).toContain('1.5 is outside 0–1');
    expect(errorsOf({ ...BAR, trimStart: -0.1 }).join('\n')).toContain('-0.1 is outside 0–1');
    expect(errorsOf({ ...BAR, trimStart: 0, trimEnd: 1 })).toEqual([]);
  });

  it('wants numbers', () => {
    expect(errorsOf({ ...BAR, trimEnd: 'true' }).join('\n')).toContain('where number is wanted');
    expect(errorsOf({ ...BAR, trimEnd: '#fff' }).join('\n')).toContain('where number is wanted');
  });

  it('are only for polygons', () => {
    const rect = { type: 'rect', width: 5, height: 5, trimEnd: 0.5 };
    expect(errorsOf(rect).join('\n')).toContain('is not a property of a rect node');
    const capped = {
      type: 'rect',
      width: 5,
      height: 5,
      stroke: { width: 1, colour: '#fff', cap: 'round' },
    };
    expect(errorsOf(capped).join('\n')).toContain('is not a property of a stroke');
    const joined = {
      type: 'ellipse',
      width: 5,
      height: 5,
      stroke: { width: 1, colour: '#fff', join: 'round' },
    };
    expect(errorsOf(joined).join('\n')).toContain('is not a property of a stroke');
  });

  it('wants the keywords of the stroke', () => {
    expect(errorsOf({ ...BAR, stroke: { ...BAR.stroke, cap: 'pointy' } }).join('\n')).toContain(
      'must be one of butt, round, square',
    );
    expect(errorsOf({ ...BAR, stroke: { ...BAR.stroke, join: 'butt' } }).join('\n')).toContain(
      'must be one of miter, round, bevel',
    );
    expect(errorsOf({ ...BAR, stroke: { ...BAR.stroke, cap: 3 } })).not.toEqual([]);
  });

  it('wants an enum parameter for a cap to offer only caps', () => {
    const result = validateStylePack(
      {
        ...minimalPack(),
        params: [
          {
            key: 'ends',
            kind: 'enum',
            label: 'Ends',
            default: 'butt',
            choices: [
              { value: 'butt', label: 'Flat' },
              { value: 'bevel', label: 'Bevel' },
            ],
          },
        ],
        root: [{ ...BAR, stroke: { ...BAR.stroke, cap: 'var(--ends)' } }],
      },
      ['style.json'],
    );
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain('bevel');
  });

  it('can be animated as numbers, within the polygon’s own keyframes', () => {
    const result = validateStylePack(
      {
        ...minimalPack(),
        keyframes: { grow: { '0%': { trimEnd: 0 }, '100%': { trimEnd: 'var(--to)' } } },
        root: [
          {
            ...BAR,
            animations: [{ keyframes: 'grow', while: 'true', duration: '1s' }],
          },
        ],
        params: TRIM_PARAMS,
      },
      ['style.json'],
    );
    expect(result.ok).toBe(true);
  });

  function keyframeErrors(node: Record<string, unknown>): string {
    const result = validateStylePack(
      {
        ...minimalPack(),
        keyframes: { grow: { '0%': { trimEnd: 0 }, '100%': { trimEnd: 1 } } },
        root: [{ ...node, animations: [{ keyframes: 'grow', while: 'true', duration: '1s' }] }],
      },
      ['style.json'],
    );
    return result.ok ? '' : result.errors.map(formatStylePackError).join('\n');
  }

  it('refuses trim keyframes on a node that cannot be trimmed', () => {
    const refused = 'is not an open polygon with a stroke';
    expect(keyframeErrors({ ...BAR, close: 'path' })).toContain(refused);
    expect(keyframeErrors({ type: BAR.type, points: BAR.points, stroke: BAR.stroke })).toContain(
      refused,
    );
    expect(keyframeErrors({ type: BAR.type, close: 'none', points: BAR.points })).toContain(
      refused,
    );
    expect(keyframeErrors({ type: 'rect', width: 10, height: 10 })).toContain(refused);
    expect(keyframeErrors(BAR)).toBe('');
    // Other properties of the same set are no concern of the trim rule.
    const other = validateStylePack(
      {
        ...minimalPack(),
        keyframes: { fade: { '0%': { opacity: 0 }, '100%': { opacity: 1 } } },
        root: [
          {
            type: 'rect',
            width: 10,
            height: 10,
            animations: [{ keyframes: 'fade', while: 'true', duration: '1s' }],
          },
        ],
      },
      ['style.json'],
    );
    expect(other.ok).toBe(true);
  });
});
