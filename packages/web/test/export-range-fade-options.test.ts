/** The numbers behind the export dialog's range fade: its length as typed, and as the range allows. */
import { describe, expect, it } from 'vitest';
import { effectiveFadeMs, fadeMsFromSeconds } from '../src/export-ui/range-fade-options.ts';

describe('the length of the range fade', () => {
  it('is typed in seconds and kept within 0.1 to 10 s', () => {
    expect(fadeMsFromSeconds(1)).toBe(1000);
    expect(fadeMsFromSeconds(2.5)).toBe(2500);
    expect(fadeMsFromSeconds(0.04)).toBe(100);
    expect(fadeMsFromSeconds(30)).toBe(10_000);
    // Typed floats come out as whole milliseconds.
    expect(fadeMsFromSeconds(0.3)).toBe(300);
    expect(fadeMsFromSeconds(Number.NaN)).toBeNull();
    expect(fadeMsFromSeconds(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('takes at most half of a short range at each end', () => {
    expect(effectiveFadeMs(1000, 60_000)).toBe(1000);
    expect(effectiveFadeMs(1000, 1500)).toBe(750);
    expect(effectiveFadeMs(1000, 2000)).toBe(1000);
  });
});
