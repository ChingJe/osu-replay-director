/** The list `strains` a style pack reads: smoothed, scaled strain peaks, one item per section. */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '@ord/core';
import type { Item, StrainPeaks } from '@ord/core';
import { strainItems } from '../src/render/hud/pack/strain-items.ts';

const peaks = (skills: Record<string, number[]>): StrainPeaks => ({
  sectionMs: 400,
  startTime: 0,
  skills,
});

const itemsOf = (strains: StrainPeaks): Item[] => strainItems(strains) as Item[];

describe('the strains list', () => {
  const strains = peaks({
    aim: [1, 2, 4, 2],
    speed: [1, 2, 0, 2],
    // Not skills of their own: left out.
    aimNoSliders: [9, 9, 9, 9],
    other: [50, 50, 50, 50],
  });

  it('puts each section at its middle', () => {
    expect(itemsOf(strains).map((item) => item.x)).toEqual([0.125, 0.375, 0.625, 0.875]);
  });

  it('smooths each skill over three sections and scales both by the highest of the two', () => {
    // Aim smoothed 1, 2.25, 3, 2; speed smoothed 1, 1.25, 1, 1; the highest is 3.
    const items = itemsOf(strains);
    [1 / 3, 0.75, 1, 2 / 3].forEach((value, i) => {
      expect(items[i]!.aim).toBeCloseTo(value, 12);
    });
    [1 / 3, 1.25 / 3, 1 / 3, 1 / 3].forEach((value, i) => {
      expect(items[i]!.speed).toBeCloseTo(value, 12);
    });
  });

  it('adds the skills up before smoothing the total and scales it by its own highest', () => {
    // Sums 2, 4, 4, 4; smoothed 2, 3.5, 4, 3; the highest is 4.
    const items = itemsOf(strains);
    [0.5, 0.875, 1, 0.75].forEach((value, i) => {
      expect(items[i]!.total).toBeCloseTo(value, 12);
    });
  });

  it('counts flashlight in the total only', () => {
    const lit = peaks({ aim: [2, 2], speed: [0, 0], flashlight: [2, 2] });
    const [first, second] = itemsOf(lit);
    expect(first!.aim).toBe(1);
    expect(first!.total).toBe(1);
    expect(second!.total).toBe(1);
    // Without aim and speed the skills' highest is 0 and they read 0.
    const only = itemsOf(peaks({ flashlight: [1, 3] }));
    expect(only.map((item) => item.aim)).toEqual([0, 0]);
    expect(only.map((item) => item.total)).toEqual([1.25 / 1.75, 1]);
  });

  it('smooths each skill over its own sections and counts the longest', () => {
    const items = itemsOf(peaks({ aim: [2, 2, 2], speed: [2, 2] }));
    expect(items).toHaveLength(3);
    // Speed smoothed over its two sections: 1.5, 1.5; nothing past its end. Aim: 1.5, 2, 1.5.
    expect(items.map((item) => item.speed)).toEqual([0.75, 0.75, 0]);
    expect(items.map((item) => item.aim)).toEqual([0.75, 1, 0.75]);
  });

  it('counts a peak that is not a positive number as 0', () => {
    const items = itemsOf(peaks({ aim: [Number.NaN, 4, -3, Number.POSITIVE_INFINITY, 4] }));
    // Cleaned 0, 4, 0, 0, 4: smoothed 1, 2, 1, 1, 2.
    expect(items.map((item) => item.aim)).toEqual([0.5, 1, 0.5, 0.5, 1]);
  });

  it('is empty without sections, flat without strain, and has no value without strain data', () => {
    expect(strainItems(undefined)).toBeNull();
    expect(itemsOf(peaks({}))).toEqual([]);
    const flat = itemsOf(peaks({ aim: [0, 0], speed: [0, 0] }));
    expect(flat).toEqual([
      { x: 0.25, aim: 0, speed: 0, total: 0 },
      { x: 0.75, aim: 0, speed: 0, total: 0 },
    ]);
  });

  it('keeps the first sections of a very long map', () => {
    const long = peaks({
      aim: Array.from({ length: STYLE_PACK_LIMITS.strainSections + 500 }, () => 1),
    });
    expect(itemsOf(long)).toHaveLength(STYLE_PACK_LIMITS.strainSections);
  });

  it('works the list out once for the same strain data', () => {
    expect(strainItems(strains)).toBe(strainItems(strains));
  });
});
