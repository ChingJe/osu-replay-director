import { describe, expect, it } from 'vitest';
import { bpmOfBeatLength, mainBpm, mostCommonBeatLength } from '../src/beatmap/bpm.ts';

describe('mostCommonBeatLength', () => {
  it('is null without a red line', () => {
    expect(mostCommonBeatLength([], 10_000)).toBeNull();
    expect(mostCommonBeatLength([{ time: 0, beatLength: Number.NaN }], 10_000)).toBeNull();
  });

  it('counts the first line from time 0 and the last until the end', () => {
    // 500 ms from 0 (not 2,000) to 6,000 and 400 ms from 6,000 to 10,000: 6 s against 4 s.
    const points = [
      { time: 2_000, beatLength: 500 },
      { time: 6_000, beatLength: 400 },
    ];
    expect(mostCommonBeatLength(points, 10_000)).toBe(500);
    // Without the first line's start moved to 0 it would be 4 s against 4 s, and 500 still wins
    // as the first; at 13,000 the second line lasts longer.
    expect(mostCommonBeatLength(points, 13_000)).toBe(400);
  });

  it('adds up the durations of equal beat lengths (to 3 decimals)', () => {
    const points = [
      { time: 0, beatLength: 300 },
      { time: 1_000, beatLength: 500 },
      { time: 2_200, beatLength: 300.0004 },
    ];
    // 500 has the longest single stretch (1,200 ms), but 300 lasts 1,000 + 800 in all.
    expect(mostCommonBeatLength(points, 3_000)).toBe(300);
  });

  it('gives lines after the last object no time, but lets the line before reach them', () => {
    const points = [
      { time: 0, beatLength: 500 },
      { time: 1_000, beatLength: 400 },
      { time: 9_000, beatLength: 300 },
    ];
    // 400 lasts from 1,000 to 9,000 although the last object ends at 5,000 (as in lazer).
    expect(mostCommonBeatLength(points, 5_000)).toBe(400);
  });

  it('takes points in any order, the later of two at the same time, and clamps like lazer', () => {
    const points = [
      { time: 4_000, beatLength: 250 },
      { time: 0, beatLength: 1_000 },
      { time: 0, beatLength: 2 },
    ];
    // The point at 0 is clamped to 6 ms and lasts 4 s; 250 lasts 1 s.
    expect(mostCommonBeatLength(points, 5_000)).toBe(6);
  });
});

describe('mainBpm', () => {
  it('rounds to 2 decimals', () => {
    expect(mainBpm([{ time: 0, beatLength: 333.333 }], 1_000)).toBe(180);
    expect(mainBpm([{ time: 0, beatLength: 461.538461538 }], 1_000)).toBe(130);
    expect(bpmOfBeatLength(351)).toBe(170.94);
    expect(mainBpm([], 1_000)).toBeNull();
  });
});
