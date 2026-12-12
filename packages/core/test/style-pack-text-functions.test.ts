import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import {
  clipText,
  hashOf,
  joinTexts,
  sliceText,
  upper,
} from '../src/style-packs/run/text-functions.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, packWith, textOf } from './style-pack-run-fixtures.ts';

const text = (expression: string, values: Record<string, Value> = {}): string | null =>
  textOf(`{${expression}}`, { values });

/** The messages of the errors of a pack whose one text is `expression`; none when it is sound. */
function errorsOf(expression: string): string[] {
  const pack = { ...minimalPack(), root: [{ type: 'text', text: `{${expression}}` }] };
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map((error) => error.message);
}

const joinedLength = (part: string): number => joinTexts(part, part).length;
const clipped = (value: string): string => clipText(value);

describe('the text functions', () => {
  it('measures and slices by characters, not by UTF-16 units', () => {
    expect(text("length('abc')")).toBe('3');
    expect(text("length('')")).toBe('0');
    // One letter outside the basic plane is one character; a flag is two code points.
    expect(text("length('a😀b')")).toBe('3');
    expect(text("length('🇯🇵')")).toBe('2');
    expect(text("slice('a😀bc', 1, 3)")).toBe('😀b');
    expect(text("slice('abcdef', 2)")).toBe('cdef');
  });

  it('slices as JavaScript does: negative indexes, indexes out of range, a fraction', () => {
    expect(text("slice('abcdef', -2)")).toBe('ef');
    expect(text("slice('abcdef', 1, -1)")).toBe('bcde');
    expect(text("slice('abcdef', -100, 2)")).toBe('ab');
    expect(text("slice('abcdef', 4, 100)")).toBe('ef');
    expect(text("slice('abcdef', 5, 2)")).toBe('');
    expect(text("slice('abcdef', 1.9, 3.9)")).toBe('bc');
    expect(text("slice('', 0, 3)")).toBe('');
  });

  it('cuts a long text with an ellipsis', () => {
    expect(text("ellipsis('abcdef', 6)")).toBe('abcdef');
    expect(text("ellipsis('abcdefg', 6)")).toBe('abcde…');
    expect(text("ellipsis('', 3)")).toBe('');
    expect(text("ellipsis('a😀bcd', 3)")).toBe('a😀…');
    expect(text("ellipsis('abcdef', 1)")).toBe('…');
    // Below one there is no room even for the ellipsis.
    expect(text("ellipsis('abc', combo)", { combo: 0 })).toBeNull();
    expect(text("ellipsis('abc', combo)", { combo: -3 })).toBeNull();
  });

  it('takes the initial of a text in capitals', () => {
    expect(text("initial('example')")).toBe('E');
    expect(text("initial('  example')")).toBe('E');
    expect(text("initial('😀x')")).toBe('😀');
    // The capital of a ß is the two letters SS: the character is made longer.
    expect(text("initial('ßa')")).toBe('SS');
    expect(text("initial('')")).toBeNull();
    expect(text("initial('   ')")).toBeNull();
    expect(text("initial(beatmap.title) ?? '?'", { 'beatmap.title': '' })).toBe('?');
    expect(text("initial(beatmap.title) ?? '?'", { 'beatmap.title': null })).toBe('?');
  });

  it('takes the initials of the first words', () => {
    expect(text("initials('my cool channel', 2)")).toBe('MC');
    expect(text("initials('  my   cool channel ', 3)")).toBe('MCC');
    expect(text("initials('solo', 2)")).toBe('S');
    expect(text("initials('', 2)")).toBeNull();
    expect(text("initials('a b', combo)", { combo: 0 })).toBeNull();
    expect(text("initials('a b', combo)", { combo: 9 })).toBeNull();
    expect(text("initials('a b', combo)", { combo: 1.5 })).toBeNull();
    expect(text("initials('😀 x', 2)")).toBe('😀X');
  });

  it('writes a text in capitals before it is cut, so that a ß becomes two letters', () => {
    expect(text("upper('straße')")).toBe('STRASSE');
    expect(text("slice(upper('ßß'), 0, 3)")).toBe('SSS');
    expect(text("upper('')")).toBe('');
  });

  it('hashes with 32-bit FNV-1a over UTF-16 code units', () => {
    // Reference values of the algorithm (the empty text is the offset basis).
    expect(hashOf('')).toBe(2166136261);
    expect(hashOf('a')).toBe(3826002220);
    expect(hashOf('foobar')).toBe(3214735720);
    expect(text("hash('foobar')")).toBe('3214735720');
    // A letter outside the basic plane is two code units, not one code point.
    // Reference values worked out by hand from the algorithm over UTF-16 code units: 0xe9, and the
    // pair 0xd83d 0xde00 (not the code point 0x1f600).
    expect(hashOf('é')).toBe(1812687940);
    expect(hashOf('😀')).toBe(3409036472);
    expect(hashOf('😀')).not.toBe(hashOf('\ud83d'));
    expect(hashOf('abc')).toBeGreaterThanOrEqual(0);
    expect(hashOf('abc')).toBeLessThanOrEqual(0xffffffff);
  });

  it('gives no value when an argument has none', () => {
    for (const call of [
      'length(beatmap.title)',
      'slice(beatmap.title, 1)',
      'ellipsis(beatmap.title, 3)',
      'upper(beatmap.title)',
      'hash(beatmap.title)',
    ]) {
      expect(text(call, { 'beatmap.title': null }), call).toBeNull();
    }
    expect(text("slice('abc', combo)", { combo: null })).toBeNull();
    expect(text("slice('abc', 1, combo)", { combo: null })).toBeNull();
  });

  it('joins texts, with no value when either has none', () => {
    expect(text("'#' + thousands(combo)", { combo: 1234 })).toBe('#1,234');
    expect(text("'a' + 'b' + 'c'")).toBe('abc');
    expect(text("beatmap.title + 'b'", { 'beatmap.title': null })).toBeNull();
    expect(text("(beatmap.title + 'b') ?? 'none'", { 'beatmap.title': null })).toBe('none');
    expect(text("combo != null ? '#' + thousands(combo) : '—'", { combo: null })).toBe('—');
    // Numbers still add.
    expect(text('1 + 2')).toBe('3');
  });

  it('cuts what an expression gives at the longest text', () => {
    const max = STYLE_PACK_LIMITS.textValueChars;
    const title = 'y'.repeat(1500);
    // The join is cut at `textValueChars`; what is drawn is cut again at `textChars`.
    expect(joinedLength(title)).toBe(max);
    expect(STYLE_PACK_LIMITS.textChars).toBeLessThan(max);
    expect(text('beatmap.title + beatmap.title', { 'beatmap.title': title })).toHaveLength(
      STYLE_PACK_LIMITS.textChars,
    );
  });

  it('never cuts a pair of code units in the middle', () => {
    const max = STYLE_PACK_LIMITS.textValueChars;
    const emoji = '😀'.repeat(max); // 2 * max code units
    expect(joinedLength(emoji)).toBe(max);
    expect(hashOf(clipped(emoji))).toBe(hashOf('😀'.repeat(max / 2)));
  });
});

describe('the longest text', () => {
  it('cuts the results of slice and upper at 2,000 characters', () => {
    const max = STYLE_PACK_LIMITS.textValueChars;
    expect(sliceText('x'.repeat(5000), 0, 4000)).toHaveLength(max);
    expect(upper('ß'.repeat(1500))).toHaveLength(max);
    expect(sliceText('😀'.repeat(3000), 0, 3000)).toBe('😀'.repeat(max / 2));
  });
});

describe('pick', () => {
  it('chooses the argument the index names, counted from 0', () => {
    expect(text("pick(0, 'a', 'b', 'c')")).toBe('a');
    expect(text("pick(2, 'a', 'b', 'c')")).toBe('c');
    expect(text("pick(combo, 'a', 'b', 'c')", { combo: 1 })).toBe('b');
  });

  it('gives no value for an index out of range, a fraction or no value', () => {
    expect(text("pick(combo, 'a', 'b')", { combo: 2 })).toBeNull();
    expect(text("pick(combo, 'a', 'b')", { combo: -1 })).toBeNull();
    expect(text("pick(combo, 'a', 'b')", { combo: 0.5 })).toBeNull();
    expect(text("pick(combo, 'a', 'b')", { combo: null })).toBeNull();
    expect(text("pick(combo, 'a', 'b') ?? 'x'", { combo: 7 })).toBe('x');
  });

  it('works with hash and mod to pick a colour for a name', () => {
    const pack = packWith({
      root: [
        {
          type: 'rect',
          width: 10,
          height: 10,
          fill: 'pick(mod(hash(var(--name)), 3), #ff0000, #00ff00, #0000ff)',
        },
      ],
      params: [{ key: 'name', kind: 'text', label: 'Name', default: 'a', maxLength: 20 }],
    });
    const colours = ['#ff0000', '#00ff00', '#0000ff'].map((hex) => colourOfHex(hex)!);
    for (const name of ['a', 'abc', 'foobar', '']) {
      const [node] = frameOf(pack, { params: { name } });
      expect(node, name).toMatchObject({ fill: colours[hashOf(name) % 3]! });
    }
  });

  it('picks numbers as well as texts', () => {
    expect(text('pick(1, 10, 20, 30)')).toBe('20');
    // A candidate with no value is a result like any other.
    expect(text("pick(0, upper(beatmap.title), 'b')", { 'beatmap.title': null })).toBeNull();
  });
});

describe('the checker for the text functions', () => {
  it('accepts sound uses', () => {
    for (const expression of [
      "length('x')",
      "slice('x', 1)",
      "slice('x', 1, 2)",
      "ellipsis('x', 14)",
      "initial('x') ?? '?'",
      "initials('x y', 2)",
      "upper('x')",
      'hash(beatmap.title)',
      "'a' + beatmap.title",
      "pick(0, 'a', 'b')",
    ]) {
      expect(errorsOf(expression), expression).toEqual([]);
    }
  });

  it('refuses wrong argument types and counts', () => {
    expect(errorsOf('length(1)')[0]).toContain('length()');
    expect(errorsOf("slice('x')")[0]).toContain('slice() with 1 arguments');
    expect(errorsOf("slice('x', 1, 2, 3)")[0]).toContain('slice() with 4 arguments');
    expect(errorsOf("slice('x', 'y')")[0]).toContain('slice()');
    expect(errorsOf('upper(score)')[0]).toContain('upper()');
    expect(errorsOf("hash('a', 'b')")[0]).toContain('hash() with 2 arguments');
  });

  it('refuses a constant count the function cannot use', () => {
    expect(errorsOf("initials('a b', 0)")[0]).toContain('from 1 to 8');
    expect(errorsOf("initials('a b', 9)")[0]).toContain('from 1 to 8');
    expect(errorsOf("initials('a b', 1.5)")[0]).toContain('from 1 to 8');
    expect(errorsOf("ellipsis('a', 0)")[0]).toContain('ellipsis()');
    expect(errorsOf("ellipsis('a', -2)")[0]).toContain('ellipsis()');
  });

  it('refuses + on text and a number, and - on texts', () => {
    expect(errorsOf("'a' + 1")[0]).toContain('write a number as text first');
    expect(errorsOf("1 + 'a'")[0]).toContain('write a number as text first');
    expect(errorsOf("'a' - 'b'")[0]).toContain('not numbers');
  });

  it('refuses a pick with too few or too many candidates, or of different types', () => {
    expect(errorsOf("pick(0, 'a')")[0]).toContain('pick() with 2 arguments');
    const many = Array.from({ length: 33 }, () => "'a'").join(', ');
    expect(errorsOf(`pick(0, ${many})`)[0]).toContain('pick() with 34 arguments');
    const max = Array.from({ length: 32 }, () => "'a'").join(', ');
    expect(errorsOf(`pick(0, ${max})`)).toEqual([]);
    expect(errorsOf("pick(0, 'a', 1)")[0]).toContain('different types');
    expect(errorsOf("pick('x', 'a', 'b')")[0]).toContain('index that is not a number');
  });
});

describe('length of a list', () => {
  it('counts the items of a list value and is not a text length', () => {
    const list = (items: Value) => text('length(play.modList)', { 'play.modList': items });
    expect(list([{ acronym: 'HD' }, { acronym: 'DT' }])).toBe('2');
    expect(list([])).toBe('0');
    expect(list(null)).toBeNull();
    expect(errorsOf('length(play.modList)')).toEqual([]);
    expect(errorsOf('length(combo)')[0]).toContain('text or a list');
  });
});
