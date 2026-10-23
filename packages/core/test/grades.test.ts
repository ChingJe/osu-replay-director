import { describe, expect, it } from 'vitest';
import {
  REPLAY_RANKS,
  formatAccuracyFloor,
  gradeLetter,
  isReplayRank,
  rankOfGrade,
  replayAccuracy,
  replayHitCounts,
} from '../src/grades.ts';

const counts = { n300: 90, n100: 8, n50: 1, geki: 20, katu: 3, miss: 1 };

describe('grades', () => {
  it('lists every grade once, best first, and recognises only those', () => {
    expect(REPLAY_RANKS).toEqual(['XH', 'X', 'SH', 'S', 'A', 'B', 'C', 'D', 'F']);
    for (const rank of REPLAY_RANKS) expect(isReplayRank(rank)).toBe(true);
    for (const value of ['x', 'SS', 'SSH', '', null, 1, undefined]) {
      expect(isReplayRank(value)).toBe(false);
    }
  });

  it('names the rules’ grades as replay files do', () => {
    expect(rankOfGrade('SSH')).toBe('XH');
    expect(rankOfGrade('SS')).toBe('X');
    expect(rankOfGrade('SH')).toBe('SH');
    expect(rankOfGrade('D')).toBe('D');
  });

  it('shows the silver grades with their letter', () => {
    expect(REPLAY_RANKS.map(gradeLetter)).toEqual(['SS', 'SS', 'S', 'S', 'A', 'B', 'C', 'D', 'F']);
  });
});

describe('replay accuracy', () => {
  it('reads the header counts as hit counts', () => {
    expect(replayHitCounts({ counts })).toEqual({
      count300: 90,
      count100: 8,
      count50: 1,
      countMiss: 1,
    });
  });

  it('prefers the replay’s own accuracy, else computes stable’s from the counts', () => {
    expect(replayAccuracy({ counts, accuracy: 0.5 })).toBe(0.5);
    expect(replayAccuracy({ counts })).toBeCloseTo((90 * 300 + 8 * 100 + 50) / (100 * 300), 12);
    expect(replayAccuracy({ counts, accuracy: Number.NaN })).toBe(replayAccuracy({ counts }));
  });
});

describe('formatAccuracyFloor', () => {
  it('writes two decimals, rounded down, without a percent sign', () => {
    expect(formatAccuracyFloor(1)).toBe('100.00');
    expect(formatAccuracyFloor(0.99999)).toBe('99.99');
    expect(formatAccuracyFloor(0.98765)).toBe('98.76');
    expect(formatAccuracyFloor(27_700 / 30_000)).toBe('92.33');
    expect(formatAccuracyFloor(0)).toBe('0.00');
  });

  it('is not pushed down by floating-point error', () => {
    // 0.0029 * 10_000 is 28.999999999999996, 0.0003 * 10_000 is 2.9999999999999996.
    expect(formatAccuracyFloor(0.0029)).toBe('0.29');
    expect(formatAccuracyFloor(0.0003)).toBe('0.03');
    for (let n = 1; n <= 2000; n++) {
      // Every accuracy of n objects with one 100 in them, exactly as the rules compute it.
      const value = ((n - 1) * 300 + 100) / (n * 300);
      const exact = Math.floor((((n - 1) * 300 + 100) * 10_000) / (n * 300));
      expect(formatAccuracyFloor(value), String(n)).toBe((exact / 100).toFixed(2));
    }
  });

  it('clamps values outside 0–1', () => {
    expect(formatAccuracyFloor(2)).toBe('100.00');
    expect(formatAccuracyFloor(-1)).toBe('0.00');
  });
});
