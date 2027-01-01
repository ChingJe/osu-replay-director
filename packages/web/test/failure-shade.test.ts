import { describe, expect, it } from 'vitest';
import { failureShade } from '../src/scenes/failure-shade.ts';

describe('the shade over a failure', () => {
  it('darkens and reddens to the end where the effect ends a video of one play', () => {
    for (const progress of [0, 0.25, 0.5, 1]) {
      expect(failureShade(progress, false), `at ${progress}`).toEqual({
        dark: 0.3 * progress,
        red: 0.4 * progress,
        redColour: 0x8a0a16,
      });
    }
  });

  it('lets the red rise and go back while the dark stays, where the effect rests', () => {
    const reds = [0, 0.25, 0.5, 0.75, 1].map((progress) => failureShade(progress, true).red);
    expect(reds[0]).toBe(0);
    expect(reds[1]).toBeCloseTo(Math.SQRT1_2 * 0.34 + 0.02, 10);
    expect(reds[2]).toBeCloseTo(0.38, 10);
    expect(reds[3]).toBeCloseTo(Math.SQRT1_2 * 0.34 + 0.06, 10);
    expect(reds[4]).toBeCloseTo(0.08, 10);
    expect(failureShade(0.5, true).dark).toBeCloseTo(0.225, 10);
    expect(failureShade(1, true)).toMatchObject({ dark: 0.45, redColour: 0xbe141e });
  });

  it('keeps to the ends of the effect before and after it', () => {
    for (const rests of [false, true]) {
      expect(failureShade(-1, rests)).toEqual(failureShade(0, rests));
      expect(failureShade(2, rests)).toEqual(failureShade(1, rests));
    }
  });
});
