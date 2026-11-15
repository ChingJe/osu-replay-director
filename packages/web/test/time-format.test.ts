import { describe, expect, it } from 'vitest';
import { formatClock } from '../src/ui/time-format.ts';

describe('a time in a file', () => {
  it('is written as hours, minutes, seconds and hundredths', () => {
    expect(formatClock(0)).toBe('0:00.00');
    expect(formatClock(20)).toBe('0:00.02');
    expect(formatClock(65_500)).toBe('1:05.50');
    expect(formatClock(5_021_050)).toBe('1:23:41.05');
  });
});
