import { describe, expect, it } from 'vitest';
import { profileCsv, profileSummaryText, summarizeSteps } from '../src/export/profile.ts';
import type { ProfileSide } from '../src/export/profile.ts';

describe('summarizeSteps', () => {
  it('gives the count, mean, median, 95th percentile and maximum', () => {
    const values = Array.from({ length: 100 }, (_, index) => index + 1);
    expect(summarizeSteps(values.reverse())).toEqual({
      count: 100,
      mean: 50.5,
      p50: 50,
      p95: 95,
      max: 100,
    });
  });

  it('copes with one value and with none', () => {
    expect(summarizeSteps([3])).toEqual({ count: 1, mean: 3, p50: 3, p95: 3, max: 3 });
    expect(summarizeSteps([])).toEqual({ count: 0, mean: 0, p50: 0, p95: 0, max: 0 });
  });
});

const render: ProfileSide = {
  series: { draw: [1, 2, 3], read: [0.5, 0.25, 0.125] },
  counters: { frames: 3, bytes: 24, maxInFlight: 1 },
};
const main: ProfileSide = {
  series: { arrive: [4, 5] },
  counters: { calls: 2, loopDelayP99Ms: 1.5 },
};

describe('profileSummaryText', () => {
  it('has a table per side and every counter', () => {
    const text = profileSummaryText({ render, main });
    expect(text).toContain('Render window');
    // The main process's entries are by write call.
    expect(text).toContain('Main process (one entry per write call');
    expect(text).toMatch(/draw\s+2\.000\s+2\.000\s+3\.000\s+3\.000/);
    expect(text).toMatch(/arrive\s+4\.500/);
    expect(text).toContain('frames: 3');
    expect(text).toContain('maxInFlight: 1');
    expect(text).toContain('loopDelayP99Ms: 1.500');
  });

  it('says so when a side did not report', () => {
    const text = profileSummaryText({ render: null, main });
    expect(text).toContain('Render window: no report.');
    expect(text).toContain('arrive');
  });
});

describe('profileCsv', () => {
  it('has a row per frame and a column per series, empty where a series ends early', () => {
    expect(profileCsv({ render, main }).trimEnd().split('\n')).toEqual([
      'frame,render.draw,render.read,main.arrive_by_call',
      '0,1.000,0.500,4.000',
      '1,2.000,0.250,5.000',
      '2,3.000,0.125,',
    ]);
  });

  it('is only a header without any side', () => {
    expect(profileCsv({ render: null, main: null })).toBe('frame\n');
  });
});
