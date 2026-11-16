import { describe, expect, it } from 'vitest';
import {
  approachFadeIn,
  approachPreempt,
  automaticCursorScale,
  circleRadius,
  stackOffsetPerLevel,
} from '../src/beatmap/difficulty.ts';
import { hitWindows } from '../src/rules/stable/judgement.ts';

describe('automaticCursorScale', () => {
  // lazer's OsuCursor.GetScaleForCircleSize: 1 - 0.7 (1 + CS - 5) / 5.
  it.each([
    [0, 1.56],
    [4, 1],
    [5, 0.86],
    [7, 0.58],
    [10, 0.16],
    [4.2, 0.972],
  ])('CS %d -> %d', (cs, scale) => {
    expect(automaticCursorScale(cs)).toBeCloseTo(scale, 10);
  });
});

describe('circleRadius', () => {
  // 64 x (1 - 0.7 (CS - 5) / 5) / 2, i.e. 54.4 - 4.48 CS, times 1.00041.
  it.each([
    [0, 54.4],
    [2, 45.44],
    [4, 36.48],
    [5, 32],
    [7, 23.04],
    [10, 9.6],
    [4.2, 35.584],
  ])('CS %d -> %d px x 1.00041', (cs, unscaled) => {
    expect(circleRadius(cs)).toBeCloseTo(unscaled * 1.00041, 4);
  });

  it('is a single-precision number', () => {
    for (const cs of [0, 3.7, 4, 6.5, 10]) {
      expect(Math.fround(circleRadius(cs))).toBe(circleRadius(cs));
    }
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
  // floor(80 - 6 OD) - 0.5, floor(140 - 8 OD) - 0.5, floor(200 - 10 OD) - 0.5;
  // a circle is missed at the first whole millisecond after the whole-millisecond 50 window.
  it.each([
    [0, 79.5, 139.5, 199.5],
    [5, 49.5, 99.5, 149.5],
    [8, 31.5, 75.5, 119.5],
    [8.5, 28.5, 71.5, 114.5],
    [9.5, 22.5, 63.5, 104.5],
    [10, 19.5, 59.5, 99.5],
  ])('OD %d -> %d / %d / %d', (od, hit300, hit100, hit50) => {
    expect(hitWindows(od)).toEqual({ hit300, hit100, hit50, missAfter: hit50 + 1.5 });
  });

  it('takes OD in single precision, so 10 x 8.3 falls just below 83', () => {
    // 200 - 10 x 8.3 is 117 exactly, but 8.3 in single precision is a little
    // more than 8.3, which leaves the 50 window at 116.
    expect(hitWindows(8.3).hit50).toBe(115.5);
  });
});

describe('stackOffsetPerLevel', () => {
  it('is -6.4 px at CS 0 scale and scales with the radius', () => {
    expect(stackOffsetPerLevel(64)).toBeCloseTo(-6.4, 10);
    expect(stackOffsetPerLevel(32)).toBeCloseTo(-3.2, 10);
  });
});
