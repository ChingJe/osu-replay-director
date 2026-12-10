import { describe, expect, it } from 'vitest';
import { formatCount } from '../src/text-format.ts';

describe('formatCount', () => {
  it('writes a whole number with thousands separators', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1234567)).toBe('1,234,567');
    expect(formatCount(-1234)).toBe('-1,234');
  });

  it('keeps the decimals of a number that has some', () => {
    expect(formatCount(59.94)).toBe('59.94');
    expect(formatCount(1234.5)).toBe('1,234.5');
  });
});
