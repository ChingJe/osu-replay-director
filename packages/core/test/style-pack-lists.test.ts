import { describe, expect, it } from 'vitest';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { indexOfItem, sliceList, takeItems } from '../src/style-packs/run/list-functions.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith, textOf } from './style-pack-run-fixtures.ts';

/** Ten rows named A to J; the row numbered `live` (from 0) is the live one. */
function rows(live: number | null, count = 10): Item[] {
  return Array.from({ length: count }, (_, index) => ({
    rank: index + 1,
    name: String.fromCharCode(65 + index),
    live: index === live,
  }));
}

const names = (items: readonly Item[]): string => items.map((item) => item.name).join('');

describe('the list functions', () => {
  it('takes the first n items', () => {
    expect(names(takeItems(rows(null), 3))).toBe('ABC');
    expect(names(takeItems(rows(null), 3, 'live'))).toBe('ABC');
    expect(names(takeItems(rows(null), 30))).toBe('ABCDEFGHIJ');
    expect(takeItems(rows(null), 3.9)).toHaveLength(3);
  });

  it('gives nothing for a count below 1', () => {
    expect(takeItems(rows(1), 0, 'live')).toEqual([]);
    expect(takeItems(rows(1), -2)).toEqual([]);
    expect(takeItems(rows(1), 0.5)).toEqual([]);
  });

  it('keeps the live item when it is inside the first n', () => {
    expect(names(takeItems(rows(1), 3, 'live'))).toBe('ABC');
    expect(names(takeItems(rows(2), 3, 'live'))).toBe('ABC');
    expect(names(takeItems(rows(0), 3, 'live'))).toBe('ABC');
  });

  it('puts the live item last when it is beyond the first n', () => {
    expect(names(takeItems(rows(3), 3, 'live'))).toBe('ABD');
    expect(names(takeItems(rows(9), 3, 'live'))).toBe('ABJ');
    expect(names(takeItems(rows(9), 1, 'live'))).toBe('J');
  });

  it('takes the first n when no item has the field', () => {
    expect(names(takeItems(rows(null), 3, 'live'))).toBe('ABC');
    // Without the field's name the live item gets no place of its own.
    expect(names(takeItems(rows(9), 3))).toBe('ABC');
  });

  it('keeps the first item with the field when several have it', () => {
    const several = rows(4).map((item, index) => ({ ...item, live: index === 4 || index === 6 }));
    expect(names(takeItems(several, 3, 'live'))).toBe('ABE');
  });

  it('slices as JavaScript does', () => {
    expect(names(sliceList(rows(null), -3))).toBe('HIJ');
    expect(names(sliceList(rows(null), 2, 4))).toBe('CD');
    expect(names(sliceList(rows(null), 8, 100))).toBe('IJ');
    expect(names(sliceList(rows(null), 1.9, 3.9))).toBe('BC');
    expect(sliceList(rows(null), 5, 2)).toEqual([]);
    expect(names(sliceList(rows(null), -100, 2))).toBe('AB');
  });

  it('finds the first item with a field true', () => {
    expect(indexOfItem(rows(4), 'live')).toBe(4);
    expect(indexOfItem(rows(0), 'live')).toBe(0);
    expect(indexOfItem(rows(null), 'live')).toBeNull();
    expect(indexOfItem([], 'live')).toBeNull();
  });
});

/** A leaderboard pack drawing one text per item of `each`, with `vars`. */
function boardPack(each: string, vars: Record<string, string> = {}, max = 20) {
  return packWith(
    {
      vars,
      root: [
        {
          type: 'repeat',
          each,
          max,
          item: { type: 'text', text: '{item.name}' },
        },
      ],
    },
    'leaderboard',
  );
}

function drawn(each: string, board: Value, vars: Record<string, string> = {}): string[] {
  const manifest = boardPack(each, vars);
  const group = only(frameOf(manifest, { values: { 'leaderboard.rows': board } }), 'group');
  return group.children.map((child) => (child.type === 'text' ? child.text : '?'));
}

describe('a list as the each of a repeat', () => {
  it('still draws a list value', () => {
    expect(drawn('leaderboard.rows', rows(null, 3))).toEqual(['A', 'B', 'C']);
  });

  it('draws the list a variable holds, with the live row among the first n', () => {
    const vars = { shown: "take(leaderboard.rows, 3, 'live')" };
    expect(drawn('var(--shown)', rows(1), vars)).toEqual(['A', 'B', 'C']);
    expect(drawn('var(--shown)', rows(7), vars)).toEqual(['A', 'B', 'H']);
  });

  it('draws take and slice written in the each itself', () => {
    expect(drawn('take(leaderboard.rows, 2)', rows(null))).toEqual(['A', 'B']);
    expect(drawn('slice(leaderboard.rows, -2)', rows(null))).toEqual(['I', 'J']);
    expect(drawn('slice(take(leaderboard.rows, 6), 2, 4)', rows(null))).toEqual(['C', 'D']);
  });

  it('follows a list through variables and conditions', () => {
    const vars = {
      all: 'leaderboard.rows',
      shown: 'take(var(--all), 2)',
      choice: 'var(--shown)',
      pick: 'length(var(--all)) > 5 ? var(--choice) : slice(var(--all), 0, 1)',
    };
    expect(drawn('var(--pick)', rows(null, 8), vars)).toEqual(['A', 'B']);
    expect(drawn('var(--pick)', rows(null, 4), vars)).toEqual(['A']);
  });

  it('draws nothing without the list', () => {
    expect(drawn("take(leaderboard.rows, 3, 'live')", null)).toEqual([]);
    expect(drawn('leaderboard.rows', null)).toEqual([]);
  });

  it('counts the items of a list and finds the live one', () => {
    const manifest = packWith(
      {
        vars: { shown: "take(leaderboard.rows, 4, 'live')" },
        root: [
          {
            type: 'text',
            text: "{length(var(--shown))}/{length(leaderboard.rows)}/{fixed(indexOf(var(--shown), 'live') ?? -1, 0)}",
          },
        ],
      },
      'leaderboard',
    );
    const text = (board: Value) => {
      const [node] = frameOf(manifest, { values: { 'leaderboard.rows': board } });
      return node?.type === 'text' ? node.text : null;
    };
    expect(text(rows(2))).toBe('4/10/2');
    expect(text(rows(8))).toBe('4/10/3');
    expect(text(rows(null, 3))).toBe('3/3/-1');
    expect(text(rows(null, 0))).toBe('0/0/-1');
    // No leaderboard: nothing is known.
    expect(text(null)).toBeNull();
  });

  it('places a polygon on the points of a taken list', () => {
    const manifest = packWith(
      {
        vars: { shown: 'take(leaderboard.rows, 3)' },
        root: [
          {
            type: 'polygon',
            each: 'var(--shown)',
            pointX: 'item.rank * 10',
            pointY: 'index',
            fill: '#ffffff',
          },
        ],
      },
      'leaderboard',
    );
    const [node] = frameOf(manifest, { values: { 'leaderboard.rows': rows(null) } });
    expect(node?.type === 'polygon' ? node.points : null).toEqual([10, 0, 20, 1, 30, 2]);
  });
});

/** The problems of a pack whose pieces are given; none when it is sound. */
function problems(parts: Record<string, unknown>, type = 'leaderboard'): string[] {
  const json = { ...minimalPack(), id: `test:${type}.check`, type, ...parts };
  const result = validateStylePack(json, ['style.json']);
  return result.ok ? [] : result.errors.map((error) => `${error.path}: ${error.message}`);
}

const repeating = (each: string) => ({
  root: [{ type: 'repeat', each, max: 5, item: { type: 'text', text: '{item.name}' } }],
});

describe('checking the list functions', () => {
  it('accepts lists in variables and in each', () => {
    expect(
      problems({ vars: { a: "take(leaderboard.rows, 3, 'live')" }, ...repeating('var(--a)') }),
    ).toEqual([]);
    expect(problems(repeating("take(leaderboard.rows, 3, 'live')"))).toEqual([]);
    expect(problems(repeating('slice(leaderboard.rows, 1, 3)'))).toEqual([]);
  });

  it('refuses a list built anywhere else', () => {
    for (const expression of [
      'length(take(leaderboard.rows, 3))',
      'length(slice(leaderboard.rows, 1))',
      "indexOf(take(leaderboard.rows, 3, 'live'), 'live')",
    ]) {
      const found = problems({ root: [{ type: 'text', text: `{${expression}}` }] });
      expect(found.join('\n'), expression).toContain('a list can only be built in a variable');
    }
    expect(
      problems({
        root: [{ type: 'rect', width: 'length(take(leaderboard.rows, 3))', height: 10 }],
      }).join('\n'),
    ).toContain('only be built in a variable');
    // A variable's list may be read anywhere, though.
    expect(
      problems({
        vars: { a: 'take(leaderboard.rows, 3)' },
        root: [{ type: 'text', text: '{length(var(--a))}' }],
      }),
    ).toEqual([]);
  });

  it('wants a list first, and a number for the count', () => {
    expect(problems({ vars: { a: 'take(rank, 3)' } }).join('\n')).toContain('rank');
    expect(problems({ vars: { a: "take('x', 3)" } }).join('\n')).toContain(
      'where a list is wanted',
    );
    expect(problems({ vars: { a: "take(leaderboard.rows, 'x')" } }).join('\n')).toContain(
      'number is wanted',
    );
    expect(problems({ vars: { a: 'take(leaderboard.rows)' } }).join('\n')).toContain('1 arguments');
    expect(problems({ vars: { a: 'slice(leaderboard.rows)' } }).join('\n')).toContain(
      '1 arguments',
    );
    expect(problems({ vars: { a: "slice(leaderboard.rows, 'x')" } }).join('\n')).toContain(
      'number is wanted',
    );
    expect(problems({ vars: { a: 'slice(score, 1)' }, root: undefined }).join('\n')).toContain(
      'text or a list',
    );
  });

  it('wants the name of a boolean field of the list, written out', () => {
    const named = (field: string) =>
      problems({ vars: { a: `take(leaderboard.rows, 3, ${field})` } }).join('\n');
    expect(named("'live'")).toBe('');
    expect(named("'name'")).toContain('not a boolean field');
    expect(named("'nothing'")).toContain('not a boolean field');
    expect(named("'li' + 've'")).toContain('written out');
    expect(
      problems({ root: [{ type: 'text', text: "{indexOf(leaderboard.rows, 'rank')}" }] }).join(
        '\n',
      ),
    ).toContain('not a boolean field');
    expect(
      problems({ root: [{ type: 'text', text: '{indexOf(leaderboard.rows)}' }] }).join('\n'),
    ).toContain('1 arguments');
    expect(
      problems({ root: [{ type: 'text', text: "{indexOf(score, 'live')}" }] }).join('\n'),
    ).toContain('where a list is wanted');
  });

  it('finds the fields of the items from the list value the each comes from', () => {
    const vars = { a: "take(leaderboard.rows, 3, 'live')" };
    const read = (field: string) => ({
      vars,
      root: [
        { type: 'repeat', each: 'var(--a)', max: 3, item: { type: 'text', text: `{${field}}` } },
      ],
    });
    expect(problems(read('item.rank'))).toEqual([]);
    expect(problems(read('item.offset')).join('\n')).toContain('item.offset');
    // The fields of another list's items are not there.
    expect(
      problems({
        root: [
          {
            type: 'repeat',
            each: 'slice(leaderboard.rows, 1)',
            max: 3,
            item: { type: 'text', text: '{item.fade}' },
          },
        ],
      }).join('\n'),
    ).toContain('item.fade');
  });

  it('refuses an each that is not a list, and a list of another element', () => {
    expect(problems(repeating('score')).join('\n')).toContain('where a list is wanted');
    expect(problems(repeating("'x'")).join('\n')).toContain('where a list is wanted');
    expect(problems(repeating('null')).join('\n')).toContain('where a list is wanted');
    expect(problems(repeating('hitError.marks')).join('\n')).toContain('hitError element');
    expect(problems(repeating('take(hitError.marks, 3)')).join('\n')).toContain('hitError element');
    expect(
      problems({
        root: [{ type: 'repeat', each: 4, max: 5, item: { type: 'text', text: 'x' } }],
      }).join('\n'),
    ).toContain('must be a list value');
  });

  it('refuses a condition between two different lists', () => {
    const found = problems({
      vars: { a: 'score > 1 ? leaderboard.rows : play.modList' },
      ...repeating('var(--a)'),
    }).join('\n');
    expect(found).toContain('both must be the same list');
    expect(
      problems({
        vars: { a: 'score > 1 ? leaderboard.rows : null' },
        ...repeating('var(--a)'),
      }),
    ).toEqual([]);
  });

  it('records the list values the pack reads and what they need', () => {
    const json = {
      ...minimalPack(),
      id: 'test:leaderboard.needs',
      type: 'leaderboard',
      vars: { a: "take(leaderboard.rows, 3, 'live')" },
      ...repeating('var(--a)'),
    };
    const result = validateStylePack(json, ['style.json']);
    expect(result.ok && result.pack.values).toContain('leaderboard.rows');
    expect(result.ok && result.pack.needs).toEqual(['performance', 'online']);
  });

  it('keeps the text functions working on a text and a list value of the same name', () => {
    expect(textOf("{slice('abcdef', -2)}|{length('abc')}")).toBe('ef|3');
  });
});
