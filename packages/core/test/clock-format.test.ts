import { describe, expect, it } from 'vitest';
import { formatClockTime, localDateToken } from '../src/text.ts';

describe('formatClockTime', () => {
  it('rounds down to a whole second with floor', () => {
    expect(formatClockTime(0, 'floor')).toBe('0:00');
    expect(formatClockTime(59.999, 'floor')).toBe('0:59');
    expect(formatClockTime(65.999, 'floor')).toBe('1:05');
    expect(formatClockTime(3600, 'floor')).toBe('60:00');
  });

  it('rounds to the nearest second with round', () => {
    expect(formatClockTime(59.4, 'round')).toBe('0:59');
    expect(formatClockTime(59.5, 'round')).toBe('1:00');
    expect(formatClockTime(65.6, 'round')).toBe('1:06');
  });

  it('shows negative durations as zero', () => {
    expect(formatClockTime(-5, 'floor')).toBe('0:00');
    expect(formatClockTime(-0.4, 'round')).toBe('0:00');
    expect(formatClockTime(-5, 'round', true)).toBe('0:00');
  });

  it('counts hours only when asked to', () => {
    expect(formatClockTime(3723, 'round')).toBe('62:03');
    expect(formatClockTime(3723, 'round', true)).toBe('1:02:03');
    expect(formatClockTime(3599.6, 'round', true)).toBe('1:00:00');
    expect(formatClockTime(65, 'floor', true)).toBe('1:05');
  });
});

describe('localDateToken', () => {
  it('writes the date in local time with two digits per part', () => {
    expect(localDateToken(new Date(2024, 0, 5, 23, 59).getTime())).toBe('2024-01-05');
    expect(localDateToken(new Date(2024, 11, 31, 0, 0).getTime())).toBe('2024-12-31');
  });
});
