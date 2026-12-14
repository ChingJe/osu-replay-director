// What a clip keeps for other versions of its style is never an option of a style: it is dropped
// without a word when options are made whole, and never mistaken for one.
import { describe, expect, it } from 'vitest';
import { isKeptKey, keptKeyOf, withoutKept } from '../src/styles/kept-options.ts';
import { OPTION_KEY, resolveOptions } from '../src/styles/option-schema.ts';
import type { OptionSchema } from '../src/styles/option-schema.ts';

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
