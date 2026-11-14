import { describe, expect, it } from 'vitest';
import { formatClock, parseClock } from '../src/ui/time-format.ts';

describe('a time in a file', () => {
  it('is read as hours, minutes and seconds, minutes and seconds, or plain seconds', () => {
    expect(parseClock('1:23:41.05')).toBe(5_021_050);
    expect(parseClock('1:23:41')).toBe(5_021_000);
    expect(parseClock('83:41')).toBe(5_021_000);
    expect(parseClock('1:05.5')).toBe(65_500);
    expect(parseClock('83.5')).toBe(83_500);
    expect(parseClock(' 90 ')).toBe(90_000);
    expect(parseClock('0')).toBe(0);
    expect(parseClock('6:00:00')).toBe(21_600_000);
    expect(parseClock('1:75')).toBe(135_000);
    expect(parseClock('5.')).toBeNull();
  });

  it('is no time for anything else', () => {
    for (const text of [
      '',
      ':',
      'abc',
      '1:2:3:4',
      '1.5:20',
      '-5',
      '1:-5',
      '1::5',
      '1,5',
      '1e3',
      // More than the longest video, and a number too large to be one.
      '6:00:01',
      '99999999',
      '9'.repeat(400),
    ]) {
      expect(parseClock(text), text).toBeNull();
    }
  });

  it('is written the way it is read back', () => {
    for (const ms of [0, 20, 1000, 65_500, 5_021_050, 7_296_000]) {
      expect(parseClock(formatClock(ms))).toBe(ms);
    }
  });
});
