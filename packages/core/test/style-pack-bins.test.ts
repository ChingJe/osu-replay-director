/**
 * `bins(list, n)` cuts a long list (the strain graph's thousands of sections) into at most n
 * items for a pack that draws a bar for each: a bin is one item with the largest of its numbers.
 */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { binItems } from '../src/style-packs/run/list-functions.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import type { FrameNode, RectFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

const numbers = (length: number): Item[] =>
  Array.from({ length }, (_, index) => ({ x: (index + 0.5) / length, aim: index }));

describe('binItems', () => {
  it('gives the list as it is when it has at most n items', () => {
    const items = numbers(5);
    expect(binItems(items, 5)).toBe(items);
    expect(binItems(items, 6)).toBe(items);
    expect(binItems(items, 200)).toBe(items);
    const none: Item[] = [];
    expect(binItems(none, 1)).toBe(none);
  });

  it('cuts a longer list into n bins that hold every item once: bin i is ⌊i·L/n⌋ up to ⌊(i+1)·L/n⌋', () => {
    // L = 7, n = 3: bins are items 0–1, 2–3, 4–6.
    const bins = binItems(numbers(7), 3)!;
    expect(bins).toHaveLength(3);
    expect(bins.map((bin) => bin.aim)).toEqual([1, 3, 6]);
    // L = 10, n = 4: 0–1, 2–4, 5–6, 7–9.
    expect(binItems(numbers(10), 4)!.map((bin) => bin.aim)).toEqual([1, 4, 6, 9]);
  });

  it('has no empty bin and loses no item, for every length and count', () => {
    for (let length = 1; length <= 60; length++) {
      for (let n = 1; n <= length; n++) {
        const bins = binItems(numbers(length), n)!;
        expect(bins, `${length}/${n}`).toHaveLength(Math.min(n, length));
        // The largest `aim` of each bin is its last item: they rise and the last bin ends the list.
        const peaks = bins.map((bin) => bin.aim as number);
        expect(peaks[peaks.length - 1]).toBe(length - 1);
        expect(new Set(peaks).size).toBe(peaks.length);
        expect(peaks).toEqual([...peaks].sort((a, b) => a - b));
      }
    }
  });

  it('makes one bin of all the items with n = 1', () => {
    const [only, ...rest] = binItems(numbers(9), 1)!;
    expect(rest).toEqual([]);
    expect(only!.aim).toBe(8);
    expect(binItems(numbers(1), 1)).toEqual(numbers(1));
  });

  it('takes the largest of each number field, whichever item has it', () => {
    const items: Item[] = [
      { aim: 5, speed: 1 },
      { aim: 2, speed: 9 },
      { aim: 7, speed: 3 },
      { aim: 1, speed: 4 },
    ];
    expect(binItems(items, 2)).toEqual([
      { aim: 5, speed: 9 },
      { aim: 7, speed: 4 },
    ]);
  });

  it('skips null and values that are not finite, and has none when none is left', () => {
    const items: Item[] = [
      { aim: null, speed: Number.NaN },
      { aim: 3, speed: Number.POSITIVE_INFINITY },
      { aim: null, speed: null },
      { aim: null, speed: Number.NEGATIVE_INFINITY },
      { aim: -4, speed: 2 },
      { aim: -9, speed: null },
    ];
    expect(binItems(items, 3)).toEqual([
      { aim: 3, speed: null },
      { aim: null, speed: null },
      { aim: -4, speed: 2 },
    ]);
  });

  it('takes the largest even when every number of the bin is negative', () => {
    expect(binItems([{ aim: -3 }, { aim: -8 }, { aim: -5 }], 1)).toEqual([{ aim: -3 }]);
  });

  it('keeps the first item’s value for a field that is not a number', () => {
    const items: Item[] = [
      { name: 'a', live: true, aim: 1 },
      { name: 'b', live: false, aim: 2 },
      { name: 'c', live: true, aim: 3 },
      { name: null, live: false, aim: 4 },
    ];
    expect(binItems(items, 2)).toEqual([
      { name: 'a', live: true, aim: 2 },
      { name: 'c', live: true, aim: 4 },
    ]);
  });

  it('has no value for a count that is not a whole number from 1 to the limit', () => {
    expect(STYLE_PACK_LIMITS.bins).toBe(200);
    for (const n of [0, -1, 0.5, 2.5, 201, 1000, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(binItems(numbers(500), n), String(n)).toBeNull();
    }
    expect(binItems(numbers(500), 200)).toHaveLength(200);
    expect(binItems(numbers(500), 1)).toHaveLength(1);
  });

  it('reduces the longest list there is to bins, and is the same on every call', () => {
    const items = numbers(STYLE_PACK_LIMITS.strainSections);
    const bins = binItems(items, 60)!;
    expect(bins).toHaveLength(60);
    expect(binItems(items, 60)).toEqual(bins);
    expect(items).toEqual(numbers(STYLE_PACK_LIMITS.strainSections));
  });
});

const BARS = {
  type: 'repeat',
  each: 'bins(strains, 4)',
  max: 4,
  item: { type: 'rect', id: 'bar', x: 'item.x * 100', width: 2, height: 'item.aim * 10' },
};
const strains = (length: number): Item[] =>
  Array.from({ length }, (_, index) => ({
    x: (index + 0.5) / length,
    aim: ((index * 7) % 10) / 10,
    speed: 0,
    total: 0,
  }));

/** The children (bars) of the one group a repeat makes. */
const barsOf = (nodes: readonly FrameNode[]): readonly RectFrame[] =>
  only(nodes, 'group').children as RectFrame[];

describe('bins() in a pack', () => {
  it('draws a bar for each bin, with the peak of its sections', () => {
    const manifest = packWith({ root: [BARS] }, 'strainGraph');
    const bars = barsOf(frameOf(manifest, { values: { strains: strains(12) } }));
    // aim by index: 0 .7 .4 .1 .8 .5 .2 .9 .6 .3 0 .7; bins of 3.
    expect(bars.map((bar) => bar.height)).toEqual([7, 8, 9, 7]);
  });

  it('works through a variable and for a list shorter than the count', () => {
    const manifest = packWith(
      {
        vars: { shown: 'bins(strains, 4)' },
        root: [{ ...BARS, each: 'var(--shown)' }],
      },
      'strainGraph',
    );
    const count = (length: number) =>
      barsOf(frameOf(manifest, { values: { strains: strains(length) } })).length;
    expect(count(400)).toBe(4);
    expect(count(3)).toBe(3);
    expect(count(0)).toBe(0);
  });

  it('draws nothing for a list that has no value', () => {
    const manifest = packWith({ root: [BARS] }, 'strainGraph');
    expect(barsOf(frameOf(manifest, { values: { strains: null } }))).toEqual([]);
  });

  it('keeps a bin count that is an expression of parameters', () => {
    const manifest = packWith(
      {
        params: [
          { key: 'bars', kind: 'number', label: 'Bars', default: 6, min: 1, max: 200, step: 1 },
        ],
        root: [{ ...BARS, each: 'bins(strains, var(--bars))', max: 200 }],
      },
      'strainGraph',
    );
    const count = (bars: number) =>
      barsOf(frameOf(manifest, { values: { strains: strains(1000) }, params: { bars } })).length;
    expect(count(6)).toBe(6);
    expect(count(200)).toBe(200);
    // A count the function has no value for draws nothing.
    expect(count(250)).toBe(0);
  });
});

function errorsOf(each: string, vars: Record<string, string> = {}, type = 'strainGraph'): string[] {
  const result = validateStylePack(
    {
      ...minimalPack(),
      type,
      id: `test:${type}.bins`,
      vars,
      root: [{ ...BARS, each }],
    },
    ['style.json'],
  );
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('checking bins()', () => {
  it('is accepted where a list is built: the each of a repeat and a variable', () => {
    expect(errorsOf('bins(strains, 60)')).toEqual([]);
    expect(errorsOf('bins(strains, 1)')).toEqual([]);
    expect(errorsOf('bins(strains, 200)')).toEqual([]);
    expect(errorsOf('var(--shown)', { shown: 'bins(strains, 20)' })).toEqual([]);
    expect(errorsOf('bins(take(strains, 100), 10)')).toEqual([]);
  });

  it('keeps the fields of the list it is made of', () => {
    const result = validateStylePack(
      {
        ...minimalPack(),
        type: 'strainGraph',
        id: 'test:strainGraph.bins',
        root: [{ ...BARS, item: { type: 'rect', width: 'item.nothing' } }],
      },
      ['style.json'],
    );
    expect(result.ok).toBe(false);
  });

  it('wants a list and a count', () => {
    expect(errorsOf('bins(strains)').join('\n')).toContain('bins() with 1 arguments');
    expect(errorsOf('bins(strains, 3, 4)').join('\n')).toContain('bins() with 3 arguments');
    expect(errorsOf("bins('a', 3)").join('\n')).toContain('where a list is wanted');
    expect(errorsOf("bins(strains, 'a')").join('\n')).toContain('where number is wanted');
  });

  it('refuses a count written out that is not a whole number from 1 to 200', () => {
    for (const count of ['0', '-1', '201', '2.5']) {
      expect(errorsOf(`bins(strains, ${count})`).join('\n'), count).toContain(
        'a count that is not a whole number from 1 to 200',
      );
    }
  });

  it('builds a list, so it is not allowed where only a value may be', () => {
    const pack = {
      ...minimalPack(),
      type: 'strainGraph',
      id: 'test:strainGraph.bins',
      root: [{ type: 'text', text: '{length(bins(strains, 10))}' }],
    };
    const result = validateStylePack(pack, ['style.json']);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain('a list can only be built');
  });

  it('is only for lists that are open to the element', () => {
    expect(errorsOf('bins(strains, 4)', {}, 'score').join('\n')).toContain('strains');
  });
});
