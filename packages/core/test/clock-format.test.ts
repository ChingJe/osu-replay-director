import { describe, expect, it } from 'vitest';
import { formatClockTime, localDateToken, zonedDateToken } from '../src/text.ts';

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

describe('zonedDateToken', () => {
  // 2024-01-05 23:30 UTC
  const instant = Date.UTC(2024, 0, 5, 23, 30);

  it('writes the calendar date of the zone, whatever this computer is in', () => {
    expect(zonedDateToken(instant, 0)).toBe('2024-01-05');
    expect(zonedDateToken(instant, 540)).toBe('2024-01-06');
    expect(zonedDateToken(instant, -480)).toBe('2024-01-05');
  });

  it('changes the day exactly at local midnight', () => {
    const midnight = Date.UTC(2024, 11, 31, 15, 0); // 2025-01-01 00:00 at +9:00
    expect(zonedDateToken(midnight - 1, 540)).toBe('2024-12-31');
    expect(zonedDateToken(midnight, 540)).toBe('2025-01-01');
  });

  it("uses this computer's zone without an offset", () => {
    const local = new Date(2024, 2, 9, 0, 0).getTime();
    expect(zonedDateToken(local, null)).toBe('2024-03-09');
    expect(zonedDateToken(local, null)).toBe(localDateToken(local));
  });
});
