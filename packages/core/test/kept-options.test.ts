// What a clip keeps for other versions of its style is never an option of a style: it is dropped
// without a word when options are made whole, and never mistaken for one.
import { describe, expect, it } from 'vitest';
import {
  KEPT_BOX_KEY,
  isKeptKey,
  keptKeyOf,
  keptOf,
  withOption,
  withoutKept,
} from '../src/styles/kept-options.ts';
import { MAX_OPTIONS, OPTION_KEY, resolveOptions } from '../src/styles/option-schema.ts';
import type { OptionSchema, OptionValue } from '../src/styles/option-schema.ts';
import { withKeptBox } from '../src/edit/kept-box.ts';

const schema: OptionSchema = [
  { key: 'size', label: 'Size', kind: 'number', default: 10, min: 0, max: 50, step: 1 },
];

describe('the reserved keys of kept values', () => {
  it('are keys the stored form takes, one for each option, and none of them an option key', () => {
    expect(keptKeyOf('size')).toBe('zKeptSize');
    expect(OPTION_KEY.test(keptKeyOf('size')!)).toBe(true);
    expect(isKeptKey('zKeptSize')).toBe(true);
    expect(isKeptKey('zKept0')).toBe(true);
    expect(isKeptKey('size')).toBe(false);
    expect(keptKeyOf('a'.repeat(30))).toBeNull();
    expect(withoutKept({ size: 5, zKeptSize: 80, zKept0: 'x' })).toEqual({ size: 5 });
  });

  it('go when the person sets that very option, and stay for the others', () => {
    const values = { size: 5, zKeptSize: 80, zKeptGlow: true, zKept0: 'x' };
    expect(withOption(values, 'size', 20)).toEqual({ size: 20, zKeptGlow: true, zKept0: 'x' });
    expect(values.zKeptSize).toBe(80);
    expect(keptOf(values)).toEqual({ zKeptSize: 80, zKeptGlow: true, zKept0: 'x' });
  });

  it('are dropped without a warning when options are made whole', () => {
    const resolved = resolveOptions(schema, { size: 20, zKeptSize: 80, zKept0: 'x', other: 1 });
    expect(resolved.values).toEqual({ size: 20 });
    expect(resolved.issues).toEqual([{ key: 'other', problem: 'unknown' }]);
  });

  it('are an option like any other when a style has an option of that very key', () => {
    const odd: OptionSchema = [{ key: 'zKeptSize', label: 'Odd', kind: 'boolean', default: false }];
    expect(resolveOptions(odd, { zKeptSize: true }).values).toEqual({ zKeptSize: true });
  });
});

describe('the box kept beside the options', () => {
  const kept = { origin: { x: 1, y: 2, width: 3, height: 4 }, place: null, shown: null };
  const options = (count: number): Record<string, OptionValue> =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`option${i}`, i]));

  it('takes the last place there is, and none when a style has the most options there may be', () => {
    expect(Object.keys(withKeptBox(options(MAX_OPTIONS - 1), kept))).toHaveLength(MAX_OPTIONS);
    // One more would make a project that cannot be opened again.
    expect(withKeptBox(options(MAX_OPTIONS), kept)).toEqual(options(MAX_OPTIONS));
    // A box kept already is replaced, not counted twice.
    const full = withKeptBox(options(MAX_OPTIONS - 1), kept);
    expect(withKeptBox(full, { ...kept, shown: kept.origin })[KEPT_BOX_KEY]).toContain('shown');
  });
});
