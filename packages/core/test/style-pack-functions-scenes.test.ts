/**
 * The functions `sin`, `cos`, `ease`, `countUp` and `match`, and a `repeat` inside a `repeat`
 * whose list is worked out in the outer item: what they give, and what the checker asks of them.
 */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { countUpText } from '../src/style-packs/run/text-functions.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { FrameInput } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, packWith, textOf } from './style-pack-run-fixtures.ts';
import type { GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';

/** What the checker says of a text `{expr}` in a pack (none when it is sound). */
function problem(expr: string): string | null {
  const result = validateStylePack(
    { ...minimalPack(), root: [{ type: 'text', text: `{${expr}}` }] },
    ['style.json'],
  );
  return result.ok ? null : result.errors.map(formatStylePackError).join('\n');
}

const at = (expr: string, input: FrameInput = {}): string | null => textOf(`{${expr}}`, input);

describe('sin and cos', () => {
  it('take degrees', () => {
    expect(at('fixed(sin(0), 6)')).toBe('0.000000');
    expect(at('fixed(sin(90), 6)')).toBe('1.000000');
    expect(at('fixed(sin(30), 6)')).toBe('0.500000');
    expect(at('fixed(sin(270), 6)')).toBe('-1.000000');
    expect(at('fixed(cos(0), 6)')).toBe('1.000000');
    expect(at('fixed(cos(60), 6)')).toBe('0.500000');
    expect(at('fixed(cos(180), 6)')).toBe('-1.000000');
    expect(at('fixed(sin(90deg), 6)')).toBe('1.000000');
    expect(at('fixed(sin(-90), 6)')).toBe('-1.000000');
    expect(at('fixed(sin(450), 6)')).toBe('1.000000');
  });

  it('are the sine and cosine of the angle in radians, as JavaScript has them', () => {
    expect(at('fixed(sin(1), 15)')).toBe(Math.sin(Math.PI / 180).toFixed(15));
    expect(at('fixed(cos(123.5), 15)')).toBe(Math.cos((123.5 * Math.PI) / 180).toFixed(15));
  });

  it('give no value for a missing angle, and want a number', () => {
    expect(at('sin(hp)')).toBeNull();
    expect(at('fixed(cos(hp), 2)', { values: { hp: 0 } })).toBe('1.00');
    expect(problem("sin('a')")).toBe(
      'root[0].text: calls sin() with text where number is wanted (argument 1)',
    );
    expect(problem('cos(1, 2)')).toBe('root[0].text: calls cos() with 2 arguments');
  });
});

describe('ease', () => {
  it('puts a number from 0 to 1 through a named easing', () => {
    expect(at('ease(0.5, linear)')).toBe('0.5');
    expect(at('ease(0.5, out-cubic)')).toBe('0.875');
    expect(at('ease(0.5, out-quad)')).toBe('0.75');
    expect(at('ease(0.5, in-quad)')).toBe('0.25');
    expect(at('ease(0, out-quint)')).toBe('0');
    expect(at('ease(1, out-quint)')).toBe('1');
  });

  it('takes cubic-bezier and steps as an animation does', () => {
    expect(at('fixed(ease(0.5, cubic-bezier(0, 0, 1, 1)), 6)')).toBe('0.500000');
    expect(at('ease(0.3, steps(4))')).toBe('0.25');
    expect(at('ease(1, steps(4))')).toBe('1');
  });

  it('takes the back curves with an overshoot of their own, written out', () => {
    expect(at('fixed(ease(0.5, out-back(1.5)), 12)')).toBe(
      (1 + 2.5 * (0.5 - 1) ** 3 + 1.5 * (0.5 - 1) ** 2).toFixed(12),
    );
    expect(at('fixed(ease(0.5, out-back(1.70158)), 6)')).toBe(at('fixed(ease(0.5, out-back), 6)'));
    expect(at('fixed(ease(0.25, in-back(2)), 6)')).toBe((3 * 0.25 ** 3 - 2 * 0.25 ** 2).toFixed(6));
    expect(Number(at('fixed(ease(0.1, in-out-back(1.5)), 6)'))).toBeLessThan(0);
    expect(problem('ease(0.5, out-back(1.5))')).toBeNull();
    expect(problem('ease(0.5, in-back(0))')).toBeNull();
    expect(problem('ease(0.5, in-out-back(10))')).toBeNull();
    for (const bad of ['out-back(11)', 'in-back(-1)', 'in-out-back(hp)', 'out-back(1 + 1)']) {
      expect(problem(`ease(0.5, ${bad})`), bad).toContain(
        'with an overshoot that is not a number written out from 0 to 10',
      );
    }
    expect(problem('ease(0.5, out-back(1, 2))')).toBe(
      'root[0].text: calls out-back() with 2 arguments',
    );
  });

  it('holds its first argument between 0 and 1, and lets the easing overshoot', () => {
    expect(at('ease(2, out-cubic)')).toBe('1');
    expect(at('ease(-3, out-quad)')).toBe('0');
    expect(Number(at('fixed(ease(0.5, out-back), 6)'))).toBeCloseTo(1.0876975, 5);
    expect(at('ease(hp, linear)', { values: { hp: 0.25 } })).toBe('0.25');
  });

  it('gives no value without a number', () => {
    expect(at('ease(hp, linear)')).toBeNull();
  });

  it('wants an easing written out as its second argument', () => {
    expect(problem('ease(0.5, hp)')).toBe(
      'root[0].text: calls ease() with an easing that is not written out',
    );
    expect(problem('ease(0.5, hp > 1 ? linear : ease-in)')).toBe(
      'root[0].text: calls ease() with an easing that is not written out',
    );
    expect(problem("ease(0.5, 'linear')")).toBe(
      'root[0].text: calls ease() with an easing that is not written out',
    );
    expect(problem('ease(0.5)')).toBe('root[0].text: calls ease() with 1 arguments');
    expect(problem("ease('a', linear)")).toBe(
      'root[0].text: calls ease() with text where number is wanted (argument 1)',
    );
    expect(problem('ease(0.5, linear)')).toBeNull();
    expect(problem('ease(0.5, cubic-bezier(0.1, 0.2, 0.3, 0.4))')).toBeNull();
  });
});

describe('countUp', () => {
  it('multiplies each number of a text by t, written as it was', () => {
    expect(at("countUp('#1,284', 0.5)")).toBe('#642');
    expect(at("countUp('98.71%', 0.25)")).toBe('24.68%');
    expect(at("countUp('9,872 → 9,901pp', 0)")).toBe('0 → 0pp');
    expect(at("countUp('52,418,270', 0.1)")).toBe('5,241,827');
    expect(at("countUp('3.50', 0.5)")).toBe('1.75');
    expect(at("countUp('no digits', 0.3)")).toBe('no digits');
  });

  it('keeps thousands separators only where the number had them', () => {
    expect(at("countUp('1,000 and 1000', 0.5)")).toBe('500 and 500');
    expect(at("countUp('2,000,000', 0.5)")).toBe('1,000,000');
    expect(at("countUp('2000000', 0.5)")).toBe('1000000');
    // A number counted up past a thousand keeps its comma when it had one.
    expect(at("countUp('1,999', 0.9)")).toBe('1,799');
  });

  it('is the text itself at 1 and beyond, and zeros below 0', () => {
    expect(at("countUp('#1,284', 1)")).toBe('#1,284');
    expect(at("countUp('#1,284', 4)")).toBe('#1,284');
    expect(at("countUp('#1,284', -1)")).toBe('#0');
  });

  it('gives back the very text at 1, with numbers written any way', () => {
    // Counting 007 up to 1 would write it 7: at 1 the text is left as it is.
    expect(at("countUp('#007 and 1,5', 1)")).toBe('#007 and 1,5');
    expect(at("countUp('#007', 0.99)")).toBe('#7');
  });

  it('counts a text made of other texts, with ease', () => {
    expect(
      at("countUp('#' + thousands(score), ease(0.5, linear))", { values: { score: 1284 } }),
    ).toBe('#642');
  });

  it('gives no value for no text or no t, and wants a text and a number', () => {
    expect(at('countUp(player.name, 0.5)')).toBeNull();
    expect(at("countUp('1', hp)")).toBeNull();
    expect(problem('countUp(1, 0.5)')).toBe(
      'root[0].text: calls countUp() with number where text is wanted (argument 1)',
    );
    expect(problem("countUp('1', 'a')")).toBe(
      'root[0].text: calls countUp() with text where number is wanted (argument 2)',
    );
  });

  it('has the same function as the text it is meant to give', () => {
    expect(countUpText('#1,284', 0.5)).toBe('#642');
    expect(countUpText('1', 1)).toBe('1');
  });
});

describe('match', () => {
  it('gives the result after the key x equals, else the last argument', () => {
    const pick = (combo: number): string | null =>
      at("match(combo, 0, 'zero', 1, 'one', -1, 'minus', 'many')", { values: { combo } });
    expect(pick(0)).toBe('zero');
    expect(pick(1)).toBe('one');
    expect(pick(-1)).toBe('minus');
    expect(pick(7)).toBe('many');
  });

  it('matches texts, switches and colours', () => {
    expect(at("match(client, 'stable', 1, 'lazer', 2, 0)", { values: { client: 'lazer' } })).toBe(
      '2',
    );
    expect(at("match(client, 'stable', 1, 'lazer', 2, 0)", { values: { client: 'other' } })).toBe(
      '0',
    );
    expect(at("match(failed, true, 'out', false, 'in', '?')", { values: { failed: true } })).toBe(
      'out',
    );
    expect(at("match(failed, true, 'out', false, 'in', '?')", { values: { failed: false } })).toBe(
      'in',
    );
    const red = colourOfHex('#ff0000')!;
    const input = { values: { 'grade.colour': red } };
    expect(at("match(grade.colour, #ff0000, 'red', #00ff00, 'green', 'other')", input)).toBe('red');
    expect(at("match(grade.colour, #f00, 'red', 'other')", input)).toBe('red');
    expect(at("match(grade.colour, #00ff00, 'green', 'other')", input)).toBe('other');
    // The alpha is part of the colour.
    expect(at("match(grade.colour, #ff000080, 'half', 'other')", input)).toBe('other');
  });

  it('gives a colour, a number or an image where all the results are of that type', () => {
    const manifest = packWith({
      root: [{ type: 'rect', width: 5, height: 5, fill: "match(client, 'a', #ff0000, #0000ff)" }],
    });
    const [rect] = frameOf(manifest, { values: { client: 'a' } });
    expect(rect).toMatchObject({ fill: { r: 255, g: 0, b: 0 } });
  });

  it('takes the first matching key, works out only its result, and gives no value without x', () => {
    expect(at("match(hp, 1, 'a', 2, 'b', 'c')")).toBeNull();
    // A result with no value is none, too: the text is left out.
    expect(at("match(hp, 1, null, 'c')", { values: { hp: 1 } })).toBeNull();
    expect(at("match(hp, 1, null, 'c')", { values: { hp: 2 } })).toBe('c');
    // Only the chosen result is evaluated: the others may have no value.
    expect(at("match(hp, 1, 'one', 'rest ' + player.name)", { values: { hp: 1 } })).toBe('one');
  });

  it('has the key of its type: a number against numbers, with a minus sign', () => {
    expect(at("match(hp, 0.5, 'half', -0.5, 'neg', 'x')", { values: { hp: -0.5 } })).toBe('neg');
  });

  it('has an answer in the cases the checker allows and the limits it holds', () => {
    const most = STYLE_PACK_LIMITS.matchCases;
    const pairs = (count: number): string =>
      Array.from({ length: count }, (_, index) => `${index}, 'v${index}'`).join(', ');
    expect(most).toBe(32);
    expect(problem(`match(combo, ${pairs(most)}, 'x')`)).toBeNull();
    expect(problem(`match(combo, ${pairs(most + 1)}, 'x')`)).toBe(
      `root[0].text: calls match() with ${2 * most + 4} arguments (a value, 1 to ${most} pairs of a key and a result, and a result for the rest)`,
    );
    expect(at(`match(combo, ${pairs(most)}, 'x')`, { values: { combo: most - 1 } })).toBe(
      `v${most - 1}`,
    );
  });

  it('wants a value, pairs and a result for the rest', () => {
    const wrong = (count: number): string =>
      `root[0].text: calls match() with ${count} arguments (a value, 1 to 32 pairs of a key and a result, and a result for the rest)`;
    expect(problem('match(combo)')).toBe(wrong(1));
    expect(problem("match(combo, 1, 'a')")).toBe(wrong(3));
    expect(problem("match(combo, 1, 'a', 2, 'b')")).toBe(wrong(5));
    expect(problem("match(combo, 1, 'a', 'b')")).toBeNull();
  });

  it('wants keys written out of the type of x, none twice', () => {
    expect(problem("match(combo, hp, 'a', 'b')")).toBe(
      'root[0].text: calls match() with a key that is not a number, text, true or false, or colour written out',
    );
    expect(problem("match(combo, 1 + 1, 'a', 'b')")).toBe(
      'root[0].text: calls match() with a key that is not a number, text, true or false, or colour written out',
    );
    expect(problem("match(combo, null, 'a', 'b')")).toBe(
      'root[0].text: calls match() with a key that is not a number, text, true or false, or colour written out',
    );
    expect(problem("match(combo, 'a', 'a', 'b')")).toBe(
      'root[0].text: calls match() on number with a key that is text',
    );
    expect(problem("match(client, 1, 'a', 'b')")).toBe(
      'root[0].text: calls match() on text with a key that is number',
    );
    expect(problem("match(combo, 1, 'a', 1, 'b', 'c')")).toBe(
      'root[0].text: calls match() with a key twice',
    );
    expect(problem("match(combo, -1, 'a', -1, 'b', 'c')")).toBe(
      'root[0].text: calls match() with a key twice',
    );
    expect(problem("match(combo, 1, 'a', -1, 'b', 'c')")).toBeNull();
    expect(problem("match(grade.colour, #fff, 'a', #ffffff, 'b', 'c')")).toBe(
      'root[0].text: calls match() with a key twice',
    );
    expect(problem("match(failed, true, 'a', false, 'b', 'c')")).toBeNull();
    // The same text as a number and as text are not the same key.
    expect(problem("match(client, '1', 'a', '1', 'b', 'c')")).toBe(
      'root[0].text: calls match() with a key twice',
    );
  });

  it('wants results of one type, and not lists', () => {
    expect(problem("match(combo, 1, 'a', 2, 5, 'c')")).toBe(
      'root[0].text: calls match() with results of different types (text and number)',
    );
    expect(problem("match(combo, 1, 'a', null)")).toBeNull();
    expect(problem("match(combo, 1, 'a', 2)")).toBe(
      'root[0].text: calls match() with results of different types (text and number)',
    );
    const result = validateStylePack(
      {
        ...minimalPack(),
        root: [
          {
            type: 'repeat',
            each: 'match(combo, 1, play.modList, play.modList)',
            max: 2,
            item: { type: 'rect' },
          },
        ],
      },
      ['style.json'],
    );
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([
      'root[0].each: calls match() with results that are lists',
    ]);
  });

  it('is worked out where the checker is told what x is, and reads the values it names', () => {
    const result = validateStylePack(
      { ...minimalPack(), root: [{ type: 'text', text: "{match(nonsense, 1, 'a', 'b')}" }] },
      ['style.json'],
    );
    expect(result.ok).toBe(false);
  });
});

describe('a repeat inside a repeat', () => {
  const mods: Item[] = [{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'HR' }];
  const board: Item[] = [
    { rank: 1, name: 'a' },
    { rank: 2, name: 'b' },
    { rank: 3, name: 'c' },
  ];
  const values: Record<string, Value> = { 'leaderboard.rows': board, 'play.modList': mods };

  const nested = (each: string): unknown => ({
    type: 'repeat',
    each: 'leaderboard.rows',
    max: 3,
    item: {
      type: 'group',
      children: [
        { type: 'repeat', each, max: 3, item: { type: 'text', text: '{item.acronym}' } },
        { type: 'text', text: '{item.name}' },
      ],
    },
  });

  /** For each outer item, the texts the inner repeat gave and the outer item's own text. */
  function rowsOf(each: string): string[] {
    const manifest = packWith({ root: [nested(each)] }, 'leaderboard');
    const [outer] = frameOf(manifest, { values }) as GroupFrame[];
    return outer!.children.map((row) => {
      const [inner, name] = (row as GroupFrame).children as [GroupFrame, TextFrame];
      const mods = (inner.children as TextFrame[]).map((child) => child.text).join('');
      return `${mods}|${name.text}`;
    });
  }

  it('works out its list in the outer item', () => {
    // The inner list is the first `rank` mods: the outer item's rank is what `item` is there.
    expect(rowsOf('slice(play.modList, 0, item.rank)')).toEqual(['HD|a', 'HDDT|b', 'HDDTHR|c']);
  });

  it('reads the place of the outer item in it, and the item inside is its own', () => {
    expect(rowsOf('slice(play.modList, index, 3)')).toEqual(['HDDTHR|a', 'DTHR|b', 'HR|c']);
  });

  it('leaves the outer item as it was after the inner repeat', () => {
    // The text after the inner repeat is the outer item's: its name, not a mod's.
    expect(rowsOf('play.modList').map((row) => row.split('|')[1])).toEqual(['a', 'b', 'c']);
  });

  it('counts the shapes of the inner repeat as many times as the outer one draws', () => {
    const result = validateStylePack(
      {
        ...minimalPack(),
        type: 'leaderboard',
        id: 'test:leaderboard.nested',
        root: [
          {
            type: 'repeat',
            each: 'leaderboard.rows',
            max: 100,
            item: {
              type: 'repeat',
              each: 'play.modList',
              max: 100,
              item: { type: 'rect' },
            },
          },
        ],
      },
      ['style.json'],
    );
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([
      "root: could draw 10000 shapes in one frame, more than 2000; the most are drawn by the repeat at root[0] (10000 shapes: max 100 items of 100 shapes). Lower a repeat's max or draw fewer shapes in each of its items",
    ]);
  });

  it('names the three repeats that draw the most shapes when there are too many', () => {
    const repeat = (id: string, max: number, item: unknown): unknown => ({
      type: 'repeat',
      id,
      count: 1,
      max,
      item,
    });
    const rect = { type: 'rect' };
    const result = validateStylePack(
      {
        ...minimalPack(),
        root: [
          repeat('bars', 10, rect),
          {
            type: 'group',
            children: [repeat('rows', 50, repeat('cells', 40, rect)), repeat('dots', 200, rect)],
          },
          repeat('ticks', 100, { type: 'group', children: [rect, rect] }),
        ],
      },
      ['style.json'],
    );
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([
      'root: could draw 2410 shapes in one frame, more than 2000; the most are drawn by ' +
        'the repeat "rows" at root[1].children[0] (2000 shapes: max 50 items of 40 shapes), ' +
        'the repeat "dots" at root[1].children[1] (200 shapes: max 200 items of 1 shape), ' +
        'the repeat "ticks" at root[2] (200 shapes: max 100 items of 2 shapes). ' +
        "Lower a repeat's max or draw fewer shapes in each of its items",
    ]);
  });

  it('checks the inner list against the outer item’s fields', () => {
    const check = (each: string): string[] => {
      const result = validateStylePack(
        {
          ...minimalPack(),
          type: 'leaderboard',
          id: 'test:leaderboard.nested',
          root: [nested(each)],
        },
        ['style.json'],
      );
      return result.ok ? [] : result.errors.map(formatStylePackError);
    };
    expect(check('slice(play.modList, 0, item.rank)')).toEqual([]);
    expect(check('slice(play.modList, 0, item.nonsense)')).toEqual([
      'root[0].item.children[0].each: reads "item.nonsense", which the repeated list does not have',
      // With no list to take the fields from, the inner item has none to read either.
      'root[0].item.children[0].item.text: reads "item.acronym", which the repeated list does not have',
    ]);
  });
});
