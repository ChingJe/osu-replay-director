import { describe, expect, it } from 'vitest';
import {
  approachFadeIn,
  approachPreempt,
  circleRadius,
  stackOffsetPerLevel,
} from '../src/rules/difficulty.ts';
import { hitWindows } from '../src/rules/stable/judgement.ts';

describe('circleRadius', () => {
  it.each([
    [0, 54.4],
    [2, 45.44],
    [4, 36.48],
    [5, 32],
    [7, 23.04],
    [10, 9.6],
  ])('CS %d -> %d px', (cs, radius) => {
    expect(circleRadius(cs)).toBeCloseTo(radius, 10);
  });

  it('handles fractional CS', () => {
    expect(circleRadius(4.2)).toBeCloseTo(35.584, 10);
  });
});

describe('approachPreempt', () => {
  it.each([
    [0, 1800],
    [2.5, 1500],
    [4, 1320],
    [5, 1200],
    [8, 750],
    [9, 600],
    [9.5, 525],
    [10, 450],
  ])('AR %d -> %d ms', (ar, preempt) => {
    expect(approachPreempt(ar)).toBeCloseTo(preempt, 10);
  });

  // Values produced by stable/lazer: single-precision AR, truncated result.
  // The plain formula would give 1788, 1535, 1155, 735, 555, 510 and 480.
  it.each([
    [0.1, 1787],
    [2.2, 1535],
    [5.3, 1154],
    [8.1, 734],
    [9.3, 554],
    [9.6, 509],
    [9.8, 479],
    [9.2, 570],
    [9.7, 495],
  ])('AR %d -> %d ms (integer, like stable)', (ar, preempt) => {
    expect(approachPreempt(ar)).toBe(preempt);
  });

  it('is a whole number for every AR in steps of 0.1', () => {
    for (let i = 0; i <= 100; i++) {
      const preempt = approachPreempt(i / 10);
      expect(Number.isInteger(preempt)).toBe(true);
      // Never more than 1 ms below the exact line.
      const exact = i < 50 ? 1200 + 120 * (5 - i / 10) : 1200 - 150 * (i / 10 - 5);
      expect(exact - preempt).toBeGreaterThanOrEqual(-1e-9);
      expect(exact - preempt).toBeLessThan(1 + 1e-9);
    }
  });
});

describe('approachFadeIn', () => {
  it('is 400 ms whenever preempt is at least 450 ms', () => {
    expect(approachFadeIn(1800)).toBe(400);
    expect(approachFadeIn(450)).toBe(400);
  });

  it('shrinks proportionally below 450 ms', () => {
    expect(approachFadeIn(225)).toBe(200);
    expect(approachFadeIn(0)).toBe(0);
  });
});

describe('hitWindows', () => {
  it.each([
    [0, 80, 140, 200],
    [5, 50, 100, 150],
    [8, 32, 76, 120],
    [10, 20, 60, 100],
  ])('OD %d -> %d / %d / %d', (od, hit300, hit100, hit50) => {
    expect(hitWindows(od)).toEqual({ hit300, hit100, hit50 });
  });

  it('handles fractional OD', () => {
    const windows = hitWindows(8.5);
    expect(windows.hit300).toBeCloseTo(29, 10);
    expect(windows.hit100).toBeCloseTo(72, 10);
    expect(windows.hit50).toBeCloseTo(115, 10);
  });
});

describe('stackOffsetPerLevel', () => {
  it('is -6.4 px at CS 0 scale and scales with the radius', () => {
    expect(stackOffsetPerLevel(64)).toBeCloseTo(-6.4, 10);
    expect(stackOffsetPerLevel(32)).toBeCloseTo(-3.2, 10);
  });
});
