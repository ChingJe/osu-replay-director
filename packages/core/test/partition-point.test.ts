import { describe, expect, it } from 'vitest';
import { lastIndexAtOrBefore, partitionPoint } from '../src/math.ts';

describe('partitionPoint', () => {
  const list = [1, 2, 2, 2, 5];
  const upper = (x: number) => partitionPoint(list.length, (i) => list[i]! <= x);
  const lower = (x: number) => partitionPoint(list.length, (i) => list[i]! < x);

  it('is 0 for an empty list and never asks', () => {
    let asked = 0;
    expect(
      partitionPoint(0, () => {
        asked++;
        return true;
      }),
    ).toBe(0);
    expect(asked).toBe(0);
  });

  it('is the length when every entry is before and 0 when none is', () => {
    expect(upper(9)).toBe(5);
    expect(lower(9)).toBe(5);
    expect(upper(0)).toBe(0);
    expect(lower(1)).toBe(0);
  });

  it('puts ties after (upper bound) or before (lower bound) the equal entries', () => {
    expect(upper(2)).toBe(4);
    expect(lower(2)).toBe(1);
    expect(upper(3)).toBe(4);
    expect(lower(3)).toBe(4);
    expect(upper(1)).toBe(1);
  });

  it('agrees with a linear scan for every size and threshold', () => {
    for (let length = 0; length <= 9; length++) {
      for (let boundary = 0; boundary <= length; boundary++) {
        expect(partitionPoint(length, (i) => i < boundary)).toBe(boundary);
      }
    }
  });
});

describe('lastIndexAtOrBefore', () => {
  it('is the last of equal times, and -1 before the first or for no times', () => {
    expect(lastIndexAtOrBefore([], 5)).toBe(-1);
    expect(lastIndexAtOrBefore([3, 3, 7], 2)).toBe(-1);
    expect(lastIndexAtOrBefore([3, 3, 7], 3)).toBe(1);
    expect(lastIndexAtOrBefore([3, 3, 7], 100)).toBe(2);
  });
});
