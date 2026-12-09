import { describe, expect, it } from 'vitest';
import { shutterChoices, shutterFraction, shutterPercent } from '../src/prefs/shutter-choices.ts';

describe('shutter choices', () => {
  it('offers 10 % to 100 % in steps of 10 %', () => {
    expect(shutterChoices(1)).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  });

  it('adds a saved value that lies between two steps', () => {
    expect(shutterChoices(0.25)).toEqual([10, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100]);
  });

  it('converts without a floating point tail', () => {
    expect(shutterPercent(0.3)).toBe(30);
    expect(shutterPercent(0.7)).toBe(70);
    expect(shutterFraction(30)).toBe(0.3);
  });
});
