import { describe, expect, it } from 'vitest';
import { isFiniteNumber, isRecord, isString } from '../src/fs/json-guards.ts';

describe('JSON guards', () => {
  it('takes only plain objects as records', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    // An array where an object belongs (a map of folders, say) is damage, not an empty map.
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord('text')).toBe(false);
  });

  it('takes only finite numbers and strings', () => {
    expect([0, -1.5, Number.NaN, Number.POSITIVE_INFINITY, '1'].map(isFiniteNumber)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(['', 'a', 1, null].map(isString)).toEqual([true, true, false, false]);
  });
});
