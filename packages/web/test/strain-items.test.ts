/** The list `strains` a style pack reads: smoothed, scaled strain peaks, one item per section. */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '@ord/core';
import type { Item, StrainPeaks } from '@ord/core';
import { readingPeak, strainItems } from '../src/render/pack/strain-items.ts';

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
  const withReading = peaks({
    aim: [1, 2, 4, 2],
    speed: [1, 2, 0, 2],
    reading: [4, 0, 4, 0],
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

  it('scales aim, speed and reading by the highest of the three', () => {
    // Reading smoothed 2, 2, 2, 1; aim 1, 2.25, 3, 2; speed 1, 1.25, 1, 1; the highest is 3.
    const items = itemsOf(withReading);
    [2 / 3, 2 / 3, 2 / 3, 1 / 3].forEach((value, i) => {
      expect(items[i]!.reading).toBeCloseTo(value, 12);
    });
    expect(items[2]!.aim).toBeCloseTo(1, 12);
  });

  it('adds reading to the total and gives the part of the bar that is reading', () => {
    // The skills summed per section (6, 4, 8, 4), then smoothed; the highest of those is 1.
    const sums = [6, 4, 8, 4];
    const smooth = sums.map(
      (v, i) => (sums[i - 1] ?? 0) * 0.25 + v * 0.5 + (sums[i + 1] ?? 0) * 0.25,
    );
    const reading = [4, 0, 4, 0].map(
      (v, i, a) => (a[i - 1] ?? 0) * 0.25 + v * 0.5 + (a[i + 1] ?? 0) * 0.25,
    );
    const items = itemsOf(withReading);
    const highest = Math.max(...smooth);
    items.forEach((item, i) => {
      expect(item.total).toBeCloseTo(smooth[i]! / highest, 12);
      // The total times reading's share of the smoothed sum.
      expect(item.readingPart).toBeCloseTo((smooth[i]! / highest) * (reading[i]! / smooth[i]!), 12);
      expect(item.readingPart).toBeLessThanOrEqual(item.total as number);
    });
    // Reading that is the whole of the strain makes the whole of the bar.
    const only = itemsOf(peaks({ reading: [3, 3, 3] }));
    expect(only.map((item) => item.readingPart)).toEqual(only.map((item) => item.total));
  });

  it('has no reading part without reading, and reads 0 where the strain is 0', () => {
    expect(itemsOf(strains).map((item) => item.readingPart)).toEqual([0, 0, 0, 0]);
    expect(itemsOf(strains).map((item) => item.reading)).toEqual([0, 0, 0, 0]);
    const flat = itemsOf(peaks({ reading: [0, 0] }));
    expect(flat.map((item) => [item.reading, item.readingPart, item.total])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
    ]);
  });

  it('smooths reading over its own sections, whether shorter or longer than aim and speed', () => {
    const shorter = itemsOf(peaks({ aim: [2, 2, 2], speed: [2, 2, 2], reading: [4] }));
    expect(shorter).toHaveLength(3);
    // Reading smoothed over its one section: 2, and nothing past its end. Highest of the three: 2.
    expect(shorter.map((item) => item.reading)).toEqual([1, 0, 0]);
    expect(shorter.map((item) => item.aim)).toEqual([0.75, 1, 0.75]);
    const longer = itemsOf(peaks({ aim: [2], speed: [2], reading: [2, 2, 2] }));
    // The longest of the skills sets the sections; aim and speed are 0 past their ends.
    // Aim and speed smoothed 1; reading 1.5, 2, 1.5; the highest is 2.
    expect(longer).toHaveLength(3);
    expect(longer.map((item) => item.aim)).toEqual([0.5, 0, 0]);
    expect(longer.map((item) => item.speed)).toEqual([0.5, 0, 0]);
    expect(longer.map((item) => item.reading)).toEqual([0.75, 1, 0.75]);
    // The sums 6, 2, 2 smoothed: 3.5, 3, 1.5; reading's share of them: 1.5/3.5, 2/3, 1.
    const expected = [1, 3 / 3.5, 1.5 / 3.5].map((total, i) => total * [1.5 / 3.5, 2 / 3, 1][i]!);
    longer.forEach((item, i) => {
      expect(item.readingPart).toBeCloseTo(expected[i]!, 12);
    });
  });

  it('counts a reading peak that is not a positive number as 0', () => {
    const items = itemsOf(
      peaks({ aim: [1, 1, 1], reading: [Number.NaN, -5, Number.POSITIVE_INFINITY] }),
    );
    expect(items.map((item) => item.reading)).toEqual([0, 0, 0]);
    expect(items.map((item) => item.readingPart)).toEqual([0, 0, 0]);
    expect(items.map((item) => item.total)).toEqual([0.75, 1, 0.75]);
  });

  it('gives a single section its reading part', () => {
    const [only] = itemsOf(peaks({ aim: [2], speed: [2], reading: [4] }));
    // Smoothed 1, 1 and 2, the sum 8 smoothed to 4: the total is its own highest, half of it reading.
    expect(only).toEqual({ x: 0.5, aim: 0.5, speed: 0.5, reading: 1, total: 1, readingPart: 0.5 });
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
      { x: 0.25, aim: 0, speed: 0, reading: 0, total: 0, readingPart: 0 },
      { x: 0.75, aim: 0, speed: 0, reading: 0, total: 0, readingPart: 0 },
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

describe('the highest reading', () => {
  it('is the highest reading of the sections, 0 when there is none, and nothing without data', () => {
    const skills = { aim: [1, 2, 4, 2], speed: [1, 2, 0, 2] };
    // Reading smoothed 2, 2, 2, 1 against the highest of the three, 3.
    expect(readingPeak(peaks({ ...skills, reading: [4, 0, 4, 0] }))).toBeCloseTo(2 / 3, 12);
    expect(readingPeak(peaks(skills))).toBe(0);
    expect(readingPeak(undefined)).toBeNull();
  });
});
