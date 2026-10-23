import { describe, expect, it } from 'vitest';
import type { ProcessedBeatmap } from '@ord/core';
import {
  BREAK_COUNTDOWN_MIN,
  COUNTDOWN_FADE,
  INTRO_COUNTDOWN_MIN,
  countdownAt,
  countdownSections,
} from '../src/playback/countdown.ts';
import type { CountdownSection } from '../src/playback/countdown.ts';
import { makeMap } from './play-helpers.ts';

/** A map (AR 9: preempt 600) with its first object at `first` and the given breaks. */
function map(first: number, breaks: [number, number][] = []): ProcessedBeatmap {
  const base = makeMap([`100,100,${first},1,0,0:0:0:0:`, `100,100,${first + 60000},1,0,0:0:0:0:`]);
  return { ...base, breaks: breaks.map(([startTime, endTime]) => ({ startTime, endTime })) };
}

describe('countdownSections', () => {
  it('has the documented limits', () => {
    expect(INTRO_COUNTDOWN_MIN).toBe(3000);
    expect(BREAK_COUNTDOWN_MIN).toBe(1000);
    expect(COUNTDOWN_FADE).toBe(200);
  });

  it('runs the intro from the start of the attempt to the first object appearing', () => {
    expect(map(10000).difficulty.preempt).toBe(600);
    expect(countdownSections(map(10000), 0, 1)).toEqual([{ kind: 'intro', start: 0, end: 9400 }]);
    expect(countdownSections(map(10000), -1500, 1)).toEqual([
      { kind: 'intro', start: -1500, end: 9400 },
    ]);
  });

  it('has no intro countdown unless the intro is longer than 3 s', () => {
    // The regular start: two seconds before the first object.
    expect(countdownSections(map(10000), 8000, 1)).toEqual([]);
    // Exactly 3 s is not longer than 3 s.
    expect(countdownSections(map(10000), 6400, 1)).toEqual([]);
    expect(countdownSections(map(10000), 6399, 1)).toHaveLength(1);
    // Started past the intro (the `t` parameter).
    expect(countdownSections(map(10000), 30000, 1)).toEqual([]);
  });

  it('measures the intro in real time', () => {
    // 4.4 s of beatmap time is 2.93 s with DoubleTime.
    expect(countdownSections(map(10000), 5000, 1)).toHaveLength(1);
    expect(countdownSections(map(10000), 5000, 1.5)).toEqual([]);
    expect(countdownSections(map(10000), 4899, 1.5)).toHaveLength(1);
  });

  it('adds every break of at least 1 s, however long, in time order', () => {
    const beatmap = map(1000, [
      [40000, 61000],
      [20000, 21000],
      [30000, 30999],
      [5000, 7500],
    ]);
    expect(countdownSections(beatmap, -1000, 1)).toEqual([
      { kind: 'break', start: 5000, end: 7500 },
      { kind: 'break', start: 20000, end: 21000 },
      { kind: 'break', start: 40000, end: 61000 },
    ]);
    // With DoubleTime a break of 1.2 s lasts 0.8 s.
    const short = map(1000, [
      [20000, 21200],
      [30000, 31500],
    ]);
    expect(countdownSections(short, -1000, 1)).toHaveLength(2);
    expect(countdownSections(short, -1000, 1.5)).toEqual([
      { kind: 'break', start: 30000, end: 31500 },
    ]);
  });
});

describe('countdownSections with breaks that make no sense', () => {
  // First object at 13127 (appears at 12527), last one at 73127.
  const sections = (breaks: [number, number][], start = 0): CountdownSection[] =>
    countdownSections(map(13127, breaks), start, 1);
  const intro: CountdownSection = { kind: 'intro', start: 0, end: 12527 };

  it('leaves out a break that starts before the first object', () => {
    expect(sections([[500, 12000]])).toEqual([intro]);
    expect(sections([[-3000, 2000]])).toEqual([intro]);
    expect(sections([[13126, 20000]])).toEqual([intro]);
    // From the first object's time on it counts.
    expect(sections([[13127, 20000]])).toEqual([
      intro,
      { kind: 'break', start: 13127, end: 20000 },
    ]);
  });

  it('leaves out a break that ends after the last object', () => {
    expect(sections([[70000, 73128]])).toEqual([intro]);
    expect(sections([[70000, 9e6]])).toEqual([intro]);
    expect(sections([[70000, 73127]])).toEqual([
      intro,
      { kind: 'break', start: 70000, end: 73127 },
    ]);
  });

  it('measures the end of the beatmap by the end of its longest last object', () => {
    const base = makeMap(['100,100,1000,1,0,0:0:0:0:', '256,192,6000,12,4,12000,0:0:0:0:']);
    const withBreaks = {
      ...base,
      breaks: [
        { startTime: 2000, endTime: 5000 },
        { startTime: 2000, endTime: 12001 },
      ],
    };
    expect(countdownSections(withBreaks, 400, 1)).toEqual([
      { kind: 'break', start: 2000, end: 5000 },
    ]);
  });

  it('leaves out a break that is empty or backwards', () => {
    expect(sections([[30000, 30000]])).toEqual([intro]);
    expect(sections([[40000, 30000]])).toEqual([intro]);
  });

  it('has no breaks without objects', () => {
    const empty = { ...map(13127, [[20000, 30000]]), hitObjects: [] };
    expect(countdownSections(empty, 0, 1)).toEqual([]);
  });
});

describe('countdownAt', () => {
  const sections: CountdownSection[] = [
    { kind: 'intro', start: 0, end: 9400 },
    { kind: 'break', start: 20000, end: 25000 },
  ];

  it('is null outside every section', () => {
    for (const time of [-1, 9400, 15000, 19999, 25000, 1e9]) {
      expect(countdownAt(sections, time, 1), String(time)).toBeNull();
    }
    expect(countdownAt([], 100, 1)).toBeNull();
  });

  it('rounds the remaining seconds up; the last second shows 1', () => {
    const seconds = (time: number): number => countdownAt(sections, time, 1)!.remainingSeconds;
    expect(seconds(20000)).toBe(5);
    expect(seconds(20001)).toBe(5);
    expect(seconds(21000)).toBe(4);
    expect(seconds(23999)).toBe(2);
    expect(seconds(24000)).toBe(1);
    expect(seconds(24001)).toBe(1);
    expect(seconds(24999.9)).toBe(1);
    // 9.4 s left.
    expect(seconds(0)).toBe(10);
    expect(seconds(400)).toBe(9);
  });

  it('gives the remaining fraction', () => {
    expect(countdownAt(sections, 20000, 1)!.progress).toBe(1);
    expect(countdownAt(sections, 21250, 1)!.progress).toBeCloseTo(0.75, 9);
    expect(countdownAt(sections, 24999, 1)!.progress).toBeCloseTo(0.0002, 9);
    expect(countdownAt(sections, 4700, 1)!.progress).toBeCloseTo(0.5, 9);
  });

  it('fades in over the first 200 ms and out over the last', () => {
    const alpha = (time: number): number => countdownAt(sections, time, 1)!.alpha;
    expect(alpha(20000)).toBe(0);
    expect(alpha(20050)).toBeCloseTo(0.25, 9);
    expect(alpha(20200)).toBe(1);
    expect(alpha(22000)).toBe(1);
    expect(alpha(24800)).toBe(1);
    expect(alpha(24900)).toBeCloseTo(0.5, 9);
    expect(alpha(24990)).toBeCloseTo(0.05, 9);
  });

  it('counts real time: with DoubleTime beatmap time is divided by 1.5', () => {
    // The 5 s break lasts 3.33 s.
    expect(countdownAt(sections, 20000, 1.5)!.remainingSeconds).toBe(4);
    expect(countdownAt(sections, 20600, 1.5)!.remainingSeconds).toBe(3);
    expect(countdownAt(sections, 23600, 1.5)!.remainingSeconds).toBe(1);
    // The fraction is the same at any rate.
    expect(countdownAt(sections, 21250, 1.5)!.progress).toBeCloseTo(0.75, 9);
    // 150 ms of beatmap time is 100 ms: half faded in.
    expect(countdownAt(sections, 20150, 1.5)!.alpha).toBeCloseTo(0.5, 9);
    expect(countdownAt(sections, 24850, 1.5)!.alpha).toBeCloseTo(0.5, 9);
  });
});
