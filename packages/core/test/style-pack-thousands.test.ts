/**
 * `thousands(x, sep?)` writes a number with `sep` (at most two characters, a comma when left out)
 * between its thousands; the one-argument form is what it always was.
 */
import { describe, expect, it } from 'vitest';
import { thousands } from '../src/style-packs/run/format.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { textOf } from './style-pack-run-fixtures.ts';

const text = (expression: string, values: Record<string, Value> = {}): string | null =>
  textOf(`{${expression}}`, { values });

function errorsOf(expression: string): string[] {
  const pack = { ...minimalPack(), root: [{ type: 'text', text: `{${expression}}` }] };
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map((error) => error.message);
}

describe('thousands(x, sep?)', () => {
  it('writes a comma between thousands when no separator is given', () => {
    expect(thousands(1234567.6)).toBe('1,234,568');
    expect(thousands(999)).toBe('999');
    expect(thousands(1000)).toBe('1,000');
    expect(thousands(0)).toBe('0');
    expect(thousands(-1234567)).toBe('-1,234,567');
    expect(text('thousands(1234567.6)')).toBe('1,234,568');
  });

  it('writes the separator given: a space, none, two characters, one outside the basic plane', () => {
    expect(thousands(1284, ' ')).toBe('1 284');
    expect(thousands(12345678, ' ')).toBe('12 345 678');
    expect(thousands(1284, '')).toBe('1284');
    expect(thousands(1234567, '. ')).toBe('1. 234. 567');
    expect(thousands(1234567, '😀')).toBe('1😀234😀567');
    expect(thousands(-1284, ' ')).toBe('-1 284');
    expect(text("thousands(score, ' ')", { score: 1234567 })).toBe('1 234 567');
    expect(text("thousands(score, '')", { score: 1234567 })).toBe('1234567');
  });

  it('puts no separator in a number of fewer than four digits', () => {
    expect(thousands(7, ' ')).toBe('7');
    expect(thousands(999.4, ' ')).toBe('999');
    expect(thousands(-999, ' ')).toBe('-999');
  });

  it('rounds before it groups', () => {
    expect(thousands(999.5, ' ')).toBe('1 000');
    expect(thousands(1234.4, ' ')).toBe('1 234');
  });

  it('has no value for a separator of more than two characters (code points)', () => {
    expect(STYLE_PACK_LIMITS.separatorChars).toBe(2);
    expect(thousands(1234, '   ')).toBeNull();
    expect(thousands(1234, 'abc')).toBeNull();
    // Two code points that are four UTF-16 units: still two characters.
    expect(thousands(1234, '😀😀')).toBe('1😀😀234');
    expect(
      text('thousands(score, beatmap.title)', { score: 1234, 'beatmap.title': '   ' }),
    ).toBeNull();
  });

  it('has no value when an argument has none', () => {
    expect(text('thousands(score)', { score: null })).toBeNull();
    expect(text("thousands(score, ' ')", { score: null })).toBeNull();
    expect(
      text('thousands(score, beatmap.title)', { score: 1234, 'beatmap.title': null }),
    ).toBeNull();
  });

  it('is checked: a number, then a text', () => {
    expect(errorsOf('thousands(score)')).toEqual([]);
    expect(errorsOf("thousands(score, ' ')")).toEqual([]);
    expect(errorsOf("thousands(score, '')")).toEqual([]);
    expect(errorsOf("thousands(score, '. ')")).toEqual([]);
    expect(errorsOf('thousands()').join('\n')).toContain('thousands() with 0 arguments');
    expect(errorsOf("thousands(score, ',', ',')").join('\n')).toContain('3 arguments');
    expect(errorsOf('thousands(score, 1)').join('\n')).toContain('where text is wanted');
    expect(errorsOf("thousands('a')").join('\n')).toContain('where number is wanted');
  });

  it('is refused at install for a separator written out that is too long', () => {
    expect(errorsOf("thousands(score, '   ')").join('\n')).toContain(
      'a separator of more than 2 characters',
    );
    expect(errorsOf("thousands(score, '😀😀')")).toEqual([]);
  });

  it('can take its separator from a parameter', () => {
    const pack = {
      ...minimalPack(),
      params: [
        {
          key: 'separator',
          kind: 'enum',
          label: 'Separator',
          default: ' ',
          choices: [
            { value: ' ', label: 'Space' },
            { value: ',', label: 'Comma' },
          ],
        },
      ],
      root: [{ type: 'text', text: '{thousands(score, var(--separator))}' }],
    };
    expect(validateStylePack(pack, ['style.json']).ok).toBe(true);
  });
});
