/**
 * A polygon built from a list can be `stepped`: each point after the first is reached by a run
 * across at the level of the point before and then a rise or fall, so a list is one stepped line.
 * The property needs format version 3 and a list.
 */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

/** Three sections at x 10, 20, 30, drawn at y 40, 30, 35. */
const STRAINS = [
  { x: 0.1, aim: 0.5, speed: 0, total: 0.5 },
  { x: 0.2, aim: 1, speed: 0, total: 1 },
  { x: 0.3, aim: 0.75, speed: 0, total: 0.75 },
];
const FOLLOWS = { pointX: 'item.x * 100', pointY: '50 - item.aim * 20' };

function pointsOf(polygon: Record<string, unknown>): number[] {
  const manifest = packWith(
    { formatVersion: 3, root: [{ type: 'polygon', each: 'strains', ...FOLLOWS, ...polygon }] },
    'strainGraph',
  );
  return [...only(frameOf(manifest, { values: { strains: STRAINS } }), 'polygon').points];
}

function errorsOf(polygon: Record<string, unknown>, formatVersion = 3): string[] {
  const result = validateStylePack(
    {
      ...minimalPack(),
      formatVersion,
      type: 'strainGraph',
      id: 'test:strainGraph.stepped',
      root: [polygon],
    },
    ['style.json'],
  );
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('a stepped polygon', () => {
  it('runs across at the level of the point before and then moves to the point', () => {
    expect(pointsOf({ stepped: true })).toEqual([10, 40, 20, 40, 20, 30, 30, 30, 30, 35]);
  });

  it('joins the points directly when it is not stepped', () => {
    expect(pointsOf({})).toEqual([10, 40, 20, 30, 30, 35]);
    expect(pointsOf({ stepped: false })).toEqual([10, 40, 20, 30, 30, 35]);
  });

  it('is cut at untilX on its runs and rises like any line', () => {
    expect(pointsOf({ stepped: true, untilX: 25 })).toEqual([10, 40, 20, 40, 20, 30, 25, 30]);
  });

  it('is accepted in version 3 with each, and nowhere else', () => {
    const stepped = { type: 'polygon', each: 'strains', ...FOLLOWS, stepped: true };
    expect(errorsOf(stepped)).toEqual([]);
    expect(errorsOf(stepped, 2)).toEqual([
      'root[0].stepped: needs formatVersion 3 or later (this pack says 2)',
    ]);
    expect(
      errorsOf({
        type: 'polygon',
        points: [
          [0, 0],
          [10, 10],
        ],
        stepped: true,
      }),
    ).toEqual(['root[0].stepped: is only used with each']);
    expect(errorsOf({ ...stepped, stepped: 'yes' })).toEqual([
      'root[0].stepped: must be true or false',
    ]);
  });
});
