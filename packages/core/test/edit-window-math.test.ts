import { describe, expect, it } from 'vitest';
import { clamp } from '../src/math.ts';
import { clampMaxWins } from '../src/edit/plan/window-math.ts';

describe('clampMaxWins', () => {
  it('holds a value between the bounds', () => {
    expect(clampMaxWins(-1, 0, 10)).toBe(0);
    expect(clampMaxWins(5, 0, 10)).toBe(5);
    expect(clampMaxWins(11, 0, 10)).toBe(10);
  });

  it('gives the upper bound when the lower is above it, where clamp gives the lower', () => {
    for (const value of [-5, 3, 8, 20]) {
      expect(clampMaxWins(value, 10, 4)).toBe(4);
      expect(clamp(value, 10, 4)).toBe(10);
    }
  });
});
