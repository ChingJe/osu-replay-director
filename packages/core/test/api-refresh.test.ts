import { describe, expect, it } from 'vitest';
import { API_REFRESH_CHOICES_MS, DEFAULT_API_REFRESH_MS, parseApiRefreshMs } from '../src/index.ts';

describe('the lifetime of the online rankings', () => {
  it('is one hour when nothing, or something unknown or out of range, is stored', () => {
    expect(DEFAULT_API_REFRESH_MS).toBe(3600_000);
    for (const stored of [undefined, null, 'x', NaN, 0, -1, 60_000, 14 * 60_000, 3600_001, 1e12]) {
      expect(parseApiRefreshMs(stored), String(stored)).toBe(DEFAULT_API_REFRESH_MS);
    }
  });

  it('takes each choice, the shortest being 15 minutes', () => {
    for (const choice of API_REFRESH_CHOICES_MS) expect(parseApiRefreshMs(choice)).toBe(choice);
    expect(Math.min(...API_REFRESH_CHOICES_MS)).toBe(15 * 60_000);
  });
});
