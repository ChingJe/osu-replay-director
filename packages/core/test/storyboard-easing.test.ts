import { describe, expect, it } from 'vitest';
import { applyEasing } from '../src/storyboard/easing.ts';
import { EASING_TABLE, EASING_TABLE_XS } from './storyboard-easing-table.ts';

/** The names of the easings in the order of their numbers. */
const EASING_NAMES = [
  'None',
  'Out',
  'In',
  'InQuad',
  'OutQuad',
  'InOutQuad',
  'InCubic',
  'OutCubic',
  'InOutCubic',
  'InQuart',
  'OutQuart',
  'InOutQuart',
  'InQuint',
  'OutQuint',
  'InOutQuint',
  'InSine',
  'OutSine',
  'InOutSine',
  'InExpo',
  'OutExpo',
  'InOutExpo',
  'InCirc',
  'OutCirc',
  'InOutCirc',
  'InElastic',
  'OutElastic',
  'OutElasticHalf',
  'OutElasticQuarter',
  'InOutElastic',
  'InBack',
  'OutBack',
  'InOutBack',
  'InBounce',
  'OutBounce',
  'InOutBounce',
  'OutPow10',
] as const;

describe('the storyboard easings', () => {
  it('has a name for each of the 36 numbers', () => {
    expect(EASING_NAMES).toHaveLength(36);
    expect(EASING_TABLE).toHaveLength(36);
  });

  // The two sides compute the same formulas in a different order of operations, so they agree
  // to the last few bits of a double, not exactly.
  const TOLERANCE = 1e-12;

  for (let easing = 0; easing < 36; easing++) {
    it(`easing ${easing} (${EASING_NAMES[easing]}) matches the independent table`, () => {
      EASING_TABLE_XS.forEach((x, i) => {
        const expected = EASING_TABLE[easing]![i]!;
        expect(Math.abs(applyEasing(easing, x) - expected), `x = ${x}`).toBeLessThan(TOLERANCE);
      });
    });
  }

  it('starts at 0 and ends at 1', () => {
    for (let easing = 0; easing < 36; easing++) {
      expect(Math.abs(applyEasing(easing, 0)), EASING_NAMES[easing]).toBeLessThan(1e-12);
      expect(Math.abs(applyEasing(easing, 1) - 1), EASING_NAMES[easing]).toBeLessThan(1e-12);
    }
  });

  it('is linear for a number that is not an easing', () => {
    expect(applyEasing(36, 0.3)).toBe(0.3);
    expect(applyEasing(-1, 0.3)).toBe(0.3);
    expect(applyEasing(1000, 0.3)).toBe(0.3);
  });

  it('keeps the overshoot of the back and elastic curves', () => {
    expect(applyEasing(30, 0.8)).toBeGreaterThan(1);
    expect(applyEasing(29, 0.2)).toBeLessThan(0);
    expect(applyEasing(25, 0.1)).toBeGreaterThan(1);
  });
});
