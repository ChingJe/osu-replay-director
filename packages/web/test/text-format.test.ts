import { describe, expect, it } from 'vitest';
import { formatCount, joinNotices } from '../src/text-format.ts';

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

describe('joinNotices', () => {
  it('joins with a semicolon, and with a space after what ends as a sentence', () => {
    expect(joinNotices([null, null])).toBeNull();
    expect(joinNotices([null, 'one'])).toBe('one');
    expect(joinNotices(['one', 'Two', null, 'three'])).toBe('one; Two; three');
    expect(joinNotices(['One. Two.', 'Three', 'four'])).toBe('One. Two. Three; four');
  });
});
