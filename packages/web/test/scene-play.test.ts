import { describe, expect, it } from 'vitest';
import { resultScore } from '../src/export/scene-play.ts';

describe('the score the results show', () => {
  it('is the score the replay records, not the run’s own total', () => {
    // The run's total was 3 points above the game's own for a long play.
    expect(resultScore({ score: 14_110_970 }, { score: 14_110_973 })).toBe(14_110_970);
  });

  it('is the run’s total for Auto, which has no replay', () => {
    expect(resultScore(null, { score: 14_110_973 })).toBe(14_110_973);
  });

  it('is the run’s total when the replay records none', () => {
    expect(resultScore({ score: 0 }, { score: 1_234_567 })).toBe(1_234_567);
  });
});
