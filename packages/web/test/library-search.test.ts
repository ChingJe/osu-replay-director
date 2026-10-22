import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTER,
  OPEN_RANGE,
  RANGE_KEYS,
  activeConditions,
  clearCondition,
} from '../src/library/filter.ts';
import type { LibraryFilter, RangeFilter, RangeKey } from '../src/library/filter.ts';
import { filterFromSearch, formatSearch, parseSearch } from '../src/library/search-syntax.ts';
import type { SearchToken } from '../src/library/search-syntax.ts';

/** `EMPTY_FILTER` with some fields and ranges replaced. */
function filterWith(
  fields: Partial<Omit<LibraryFilter, 'ranges'>> = {},
  ranges: Partial<Record<RangeKey, RangeFilter>> = {},
): LibraryFilter {
  return { ...EMPTY_FILTER, ...fields, ranges: { ...EMPTY_FILTER.ranges, ...ranges } };
}

const atLeast = (value: number, inclusive = true): RangeFilter => ({
  min: { value, inclusive },
  max: null,
});
const below = (value: number, inclusive = false): RangeFilter => ({
  min: null,
  max: { value, inclusive },
});
const between = (min: number, max: number): RangeFilter => ({
  min: { value: min, inclusive: true },
  max: { value: max, inclusive: true },
});

/** The tokens without their spans. */
function kinds(input: string): unknown[] {
  return parseSearch(input).tokens.map(({ span: _span, ...rest }: SearchToken) => rest);
}

/** What the search box sets for `input`, starting from the empty filter. */
function typed(input: string): LibraryFilter {
  return filterFromSearch(EMPTY_FILTER, parseSearch(input));
}

describe('active conditions', () => {
  it('are none for the empty filter', () => {
    expect(activeConditions(EMPTY_FILTER, 'beatmaps')).toEqual([]);
    expect(activeConditions(EMPTY_FILTER, 'replays')).toEqual([]);
  });

  it('list every condition in order, each tab only its own', () => {
    const filter = filterWith(
      {
        text: 'free text is not a condition',
        difficultyName: 'insane',
        sources: ['lazer'],
        client: 'stable',
        date: 'd7',
        onlyWithReplays: true,
        mods: ['HD'],
        player: 'Someone',
      },
      { bpm: atLeast(180), ar: below(9), length: { min: null, max: null } },
    );
    expect(activeConditions(filter, 'beatmaps')).toEqual([
      'range:ar',
      'range:bpm',
      'difficultyName',
      'sources',
      'date',
      'onlyWithReplays',
    ]);
    expect(activeConditions(filter, 'replays')).toEqual([
      'range:ar',
      'range:bpm',
      'difficultyName',
      'sources',
      'client',
      'date',
      'mods',
      'player',
    ]);
  });

  it('count a range with only one bound', () => {
    expect(activeConditions(filterWith({}, { stars: below(5) }), 'beatmaps')).toEqual([
      'range:stars',
    ]);
  });
});

describe('clearing a condition', () => {
  const full = filterWith(
    {
      text: 'words',
      difficultyName: 'hard',
      sources: ['stable', 'imported'],
      client: 'lazer',
      date: 'd30',
      onlyWithReplays: true,
      mods: ['NM'],
      player: 'Someone',
    },
    { stars: between(5, 6), cs: atLeast(4) },
  );

  it('resets only that condition', () => {
    const cleared = clearCondition(full, 'range:stars');
    expect(cleared.ranges.stars).toEqual(OPEN_RANGE);
    expect(cleared.ranges.cs).toEqual(atLeast(4));
    expect({ ...cleared, ranges: null }).toEqual({ ...full, ranges: null });
    expect(full.ranges.stars).toEqual(between(5, 6));
  });

  it('removes each condition from the active ones', () => {
    for (const tab of ['beatmaps', 'replays'] as const) {
      for (const id of activeConditions(full, tab)) {
        const cleared = clearCondition(full, id);
        expect(activeConditions(cleared, tab), id).toEqual(
          activeConditions(full, tab).filter((other) => other !== id),
        );
        expect(cleared.text).toBe('words');
      }
    }
  });

  it('gives back the empty filter once every condition is cleared', () => {
    let filter: LibraryFilter = { ...full, text: '' };
    for (const id of activeConditions(full, 'replays')) filter = clearCondition(filter, id);
    filter = clearCondition(filter, 'onlyWithReplays');
    expect(filter).toEqual(EMPTY_FILTER);
  });
});

describe('parsing the search box', () => {
  it('reads text and conditions', () => {
    const parsed = parseSearch('camellia ar>9 stars>=6.5 length<2:30 diff="hard insane"');
    expect(parsed.text).toBe('camellia');
    expect(parsed.tokens).toEqual([
      { kind: 'text', value: 'camellia', span: { start: 0, end: 8 } },
      { kind: 'range', key: 'ar', operator: '>', value: 9, span: { start: 9, end: 13 } },
      { kind: 'range', key: 'stars', operator: '>=', value: 6.5, span: { start: 14, end: 24 } },
      { kind: 'range', key: 'length', operator: '<', value: 150, span: { start: 25, end: 36 } },
      { kind: 'name', value: 'hard insane', span: { start: 37, end: 55 } },
    ]);
  });

  it('accepts every key alias in any case and every operator', () => {
    expect(kinds('STARS>1 star<2 Sr=3 AR>=4 cs<=5 od:6 hp=7 LEN>8 length<9 bpm=180')).toEqual([
      { kind: 'range', key: 'stars', operator: '>', value: 1 },
      { kind: 'range', key: 'stars', operator: '<', value: 2 },
      { kind: 'range', key: 'stars', operator: '=', value: 3 },
      { kind: 'range', key: 'ar', operator: '>=', value: 4 },
      { kind: 'range', key: 'cs', operator: '<=', value: 5 },
      { kind: 'range', key: 'od', operator: '=', value: 6 },
      { kind: 'range', key: 'hp', operator: '=', value: 7 },
      { kind: 'range', key: 'length', operator: '>', value: 8 },
      { kind: 'range', key: 'length', operator: '<', value: 9 },
      { kind: 'range', key: 'bpm', operator: '=', value: 180 },
    ]);
    expect(kinds('d=x DIFF:y')).toEqual([
      { kind: 'name', value: 'x' },
      { kind: 'name', value: 'y' },
    ]);
  });

  it('reads decimal numbers and m:ss lengths', () => {
    expect(kinds('ar>.5 cs<10.25 length=1:05 len>0:7 length>90.5')).toEqual([
      { kind: 'range', key: 'ar', operator: '>', value: 0.5 },
      { kind: 'range', key: 'cs', operator: '<', value: 10.25 },
      { kind: 'range', key: 'length', operator: '=', value: 65 },
      { kind: 'range', key: 'length', operator: '>', value: 7 },
      { kind: 'range', key: 'length', operator: '>', value: 90.5 },
    ]);
  });

  it('ignores conditions still being typed', () => {
    for (const input of [
      'ar>',
      'ar>x',
      'ar>=',
      'stars>6.',
      'stars>6.5.1',
      'ar>-1',
      'ar>1e3',
      'ar>9x',
      'bpm=2:30',
      'length=1:75',
      'length=1:',
      'length=:30',
      'length=1:234',
      'diff=',
      'd:',
      'diff=""',
      'diff="',
    ]) {
      const parsed = parseSearch(input);
      expect(
        parsed.tokens.map((token) => token.kind),
        input,
      ).toEqual(['incomplete']);
      expect(parsed.text, input).toBe('');
      expect(parsed.tokens[0]!.span, input).toEqual({ start: 0, end: input.length });
    }
  });

  it('keeps unknown keys, name comparisons and lone operators as text', () => {
    const parsed = parseSearch('foo>3 diff>x d<=y > = :x 9>ar re:zero');
    expect(parsed.tokens.every((token) => token.kind === 'text')).toBe(true);
    expect(parsed.text).toBe('foo>3 diff>x d<=y > = :x 9>ar re:zero');
  });

  it('reads quoted names, with or without the closing quote', () => {
    expect(kinds('diff="hard insane" x')).toEqual([
      { kind: 'name', value: 'hard insane' },
      { kind: 'text', value: 'x' },
    ]);
    const open = parseSearch('a diff="hard ins');
    expect(open.tokens).toEqual([
      { kind: 'text', value: 'a', span: { start: 0, end: 1 } },
      { kind: 'name', value: 'hard ins', span: { start: 2, end: 16 } },
    ]);
  });

  it('starts a new token right after a closing quote', () => {
    const parsed = parseSearch('diff="hard"x d="a"ar>9');
    expect(parsed.tokens).toEqual([
      { kind: 'name', value: 'hard', span: { start: 0, end: 11 } },
      { kind: 'text', value: 'x', span: { start: 11, end: 12 } },
      { kind: 'name', value: 'a', span: { start: 13, end: 18 } },
      { kind: 'range', key: 'ar', operator: '>', value: 9, span: { start: 18, end: 22 } },
    ]);
  });

  it('treats quotes in free text as ordinary characters', () => {
    const parsed = parseSearch('"blue zenith"');
    expect(parsed.text).toBe('"blue zenith"');
    expect(parsed.tokens.map((token) => token.kind)).toEqual(['text', 'text']);
    expect(kinds('diff=a"b')).toEqual([{ kind: 'name', value: 'a"b' }]);
  });

  it('splits on any whitespace and joins the text with single spaces', () => {
    const parsed = parseSearch('  one\ttwo \n three  ');
    expect(parsed.text).toBe('one two three');
    expect(parsed.tokens.map((token) => token.span)).toEqual([
      { start: 2, end: 5 },
      { start: 6, end: 9 },
      { start: 12, end: 17 },
    ]);
  });

  it('parses anything without throwing', () => {
    for (const input of ['', ' ', '"', '""', '=', 'diff="', '>>>', 'ar>>9', 'ar=>9', '　']) {
      expect(() => parseSearch(input), input).not.toThrow();
    }
    expect(parseSearch('')).toEqual({ tokens: [], text: '' });
    expect(kinds('ar>>9 ar=>9')).toEqual([{ kind: 'incomplete' }, { kind: 'incomplete' }]);
  });
});

describe('the search box in the filter', () => {
  it('sets the text, ranges and name, keeping the other fields', () => {
    const before = filterWith(
      { sources: ['stable'], date: 'd7', mods: ['HD'], player: 'P', difficultyName: 'old' },
      { od: atLeast(8) },
    );
    const filter = filterFromSearch(before, parseSearch('blue ar>9 cs<=4 hp=5 zenith'));
    expect(filter).toEqual(
      filterWith(
        { text: 'blue zenith', sources: ['stable'], date: 'd7', mods: ['HD'], player: 'P' },
        {
          ar: atLeast(9, false),
          cs: below(4, true),
          hp: between(5, 5),
        },
      ),
    );
  });

  it('applies conditions in order: later bounds on a side replace earlier ones', () => {
    expect(typed('ar>5 ar>=7 ar<9').ranges.ar).toEqual({
      min: { value: 7, inclusive: true },
      max: { value: 9, inclusive: false },
    });
    expect(typed('ar>5 ar=8').ranges.ar).toEqual(between(8, 8));
    expect(typed('ar=8 ar<9').ranges.ar).toEqual({
      min: { value: 8, inclusive: true },
      max: { value: 9, inclusive: false },
    });
  });

  it('keeps a lower bound above the upper one as typed', () => {
    expect(typed('stars>7 stars<5').ranges.stars).toEqual({
      min: { value: 7, inclusive: false },
      max: { value: 5, inclusive: false },
    });
  });

  it('lets the last name win and ignores incomplete conditions', () => {
    expect(typed('d=easy diff="hard insane" ar>').difficultyName).toBe('hard insane');
    expect(typed('ar> stars>6.')).toEqual(EMPTY_FILTER);
  });
});

describe('formatting the search box', () => {
  it('writes the text, the ranges in order, then the name', () => {
    const filter = filterWith(
      { text: 'blue zenith', difficultyName: 'hard insane' },
      {
        bpm: atLeast(200, false),
        stars: { min: { value: 6.5, inclusive: true }, max: { value: 7, inclusive: false } },
        ar: between(9.3, 9.3),
        length: below(150, true),
      },
    );
    expect(formatSearch(filter)).toBe(
      'blue zenith stars>=6.5 stars<7 ar=9.3 length<=150 bpm>200 diff="hard insane"',
    );
  });

  it('writes nothing for the empty filter', () => {
    expect(formatSearch(EMPTY_FILTER)).toBe('');
  });

  it('writes bounds exactly, not rounded to the range decimals', () => {
    const filter = filterWith(
      {},
      { stars: atLeast(6.499), ar: atLeast(9.25), length: atLeast(89.6), bpm: atLeast(180.0) },
    );
    expect(formatSearch(filter)).toBe('stars>=6.499 ar>=9.25 length>=89.6 bpm>=180');
  });

  it('writes very small and very large bounds without an exponent', () => {
    const filter = filterWith(
      {},
      { stars: atLeast(1.5e-7), ar: atLeast(5e-324), bpm: atLeast(1.25e22), hp: below(1e21) },
    );
    expect(formatSearch(filter)).toBe(
      `stars>=0.00000015 ar>=0.${'0'.repeat(323)}5 hp<1${'0'.repeat(21)} bpm>=125${'0'.repeat(20)}`,
    );
  });

  it('writes equal bounds as one condition only when both are inclusive', () => {
    expect(formatSearch(filterWith({}, { cs: between(4, 4) }))).toBe('cs=4');
    expect(
      formatSearch(
        filterWith(
          {},
          { cs: { min: { value: 4, inclusive: false }, max: { value: 4, inclusive: true } } },
        ),
      ),
    ).toBe('cs>4 cs<=4');
  });

  it('quotes names with whitespace and drops quotes from names', () => {
    expect(formatSearch(filterWith({ difficultyName: 'insane' }))).toBe('diff=insane');
    expect(formatSearch(filterWith({ difficultyName: 'a "b" c' }))).toBe('diff="a b c"');
    expect(formatSearch(filterWith({ difficultyName: '"x"' }))).toBe('diff=x');
    expect(formatSearch(filterWith({ difficultyName: '"' }))).toBe('');
  });

  it('normalises the whitespace of the text', () => {
    expect(formatSearch(filterWith({ text: '  a   b ' }))).toBe('a b');
  });
});

describe('the search box round trip', () => {
  /** The fields the search box holds. */
  const held = (filter: LibraryFilter) => ({
    text: filter.text,
    ranges: filter.ranges,
    difficultyName: filter.difficultyName,
  });

  it('gives back the same filter for bounds written at the range decimals', () => {
    const filters: LibraryFilter[] = [
      EMPTY_FILTER,
      filterWith({ text: 'camellia' }, { ar: atLeast(9, false), stars: atLeast(6.5) }),
      filterWith({ difficultyName: 'hard insane' }, { length: below(150) }),
      filterWith({ text: '"blue zenith" diff>x' }, { stars: between(5.25, 5.25) }),
      filterWith({}, { stars: { min: { value: 7, inclusive: false }, max: below(5).max } }),
      filterWith({ difficultyName: 'a:b=c' }, { bpm: atLeast(0), hp: below(10, true) }),
    ];
    for (const filter of filters) {
      const text = formatSearch(filter);
      expect(held(typed(text)), text).toEqual(held(filter));
      expect(formatSearch(typed(text)), text).toBe(text);
    }
  });

  it('is stable from any typed input after one pass', () => {
    const inputs = [
      'camellia ar>9 stars>=6.5 length<2:30 diff="hard insane"',
      'STARS>6.50 Sr<7 ar:9.25 d="x y" d=z foo>3',
      'len=1:05 bpm>180 bpm>200 "blue zenith"',
      'diff="hard"x ar> stars>6. cs<=4.04',
      'diff="unterminated name',
      'ar>9.25 stars>0.005 od=8.75 length>90.5 bpm<=180.125',
      'stars>0.0000001 cs<.05 hp>=00.10 bpm>12345678901234567890123',
      `ar>1${'0'.repeat(400)}`,
    ];
    for (const input of inputs) {
      const once = formatSearch(typed(input));
      const twice = formatSearch(typed(once));
      expect(twice, input).toBe(once);
      expect(held(typed(twice)), input).toEqual(held(typed(once)));
    }
  });

  it('keeps typed bounds exactly as typed', () => {
    const cases: [string, string][] = [
      ['ar>9.25', 'ar>9.25'],
      ['stars>0.005', 'stars>0.005'],
      ['stars>=6.50 stars<6.505', 'stars>=6.5 stars<6.505'],
      ['length=1:30.5', ''],
      ['length>90.25', 'length>90.25'],
      ['cs<.05', 'cs<0.05'],
      ['od=7.123456789', 'od=7.123456789'],
    ];
    for (const [input, written] of cases) {
      const filter = typed(input);
      expect(formatSearch(filter), input).toBe(written);
      expect(held(typed(formatSearch(filter))), input).toEqual(held(filter));
    }
  });

  it('keeps the panel and the search box in step', () => {
    // The user types, then moves a slider in the panel, then removes a chip.
    let filter = filterFromSearch(filterWith({ sources: ['lazer'] }), parseSearch('camellia ar>9'));
    filter = { ...filter, ranges: { ...filter.ranges, stars: between(6, 7) } };
    expect(formatSearch(filter)).toBe('camellia stars>=6 stars<=7 ar>9');
    filter = clearCondition(filter, 'range:ar');
    const box = formatSearch(filter);
    expect(box).toBe('camellia stars>=6 stars<=7');
    // Typing again in the box keeps what only the panel holds.
    filter = filterFromSearch(filter, parseSearch(`${box} diff=insane`));
    expect(filter.sources).toEqual(['lazer']);
    expect(filter.ranges.stars).toEqual(between(6, 7));
    expect(filter.ranges.ar).toEqual(OPEN_RANGE);
    expect(activeConditions(filter, 'beatmaps')).toEqual([
      'range:stars',
      'difficultyName',
      'sources',
    ]);
    // Removing a condition's text from the box clears it.
    expect(filterFromSearch(filter, parseSearch('camellia')).ranges).toEqual(EMPTY_FILTER.ranges);
  });

  it('covers every range key', () => {
    for (const key of RANGE_KEYS) {
      const filter = filterWith({}, { [key]: atLeast(5) });
      expect(formatSearch(filter)).toBe(`${key}>=5`);
      expect(typed(`${key}>=5`).ranges[key]).toEqual(atLeast(5));
    }
  });
});
