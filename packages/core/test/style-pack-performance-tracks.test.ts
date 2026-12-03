/**
 * The history of `pp` and `pp.fcNow` that `transition()` smooths: made from the play's pp points
 * once they are known, stopped where the play is marked failed.
 */
import { describe, expect, it } from 'vitest';
import type { PlayPerformance } from '../src/api-performance.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import { performanceTrackSources } from '../src/style-packs/run/performance-tracks.ts';
import { widgetFrameAt } from '../src/widgets/widget-data.ts';
import type { LiveValues, WidgetSources } from '../src/widgets/widget-data.ts';

const PERFORMANCE: PlayPerformance = {
  points: [
    { time: 1000, starRating: 1, pp: 10, fcPp: 300 },
    { time: 2000, starRating: 2, pp: 50, fcPp: 280 },
    { time: 3000, starRating: 3, pp: 90, fcPp: 280 },
  ],
  finalPp: 90,
  fcPp: 280,
  ssPp: 300,
  calculatorVersion: 'test',
};

function sourcesOf(change: Partial<WidgetSources>): WidgetSources {
  return { performance: PERFORMANCE, markedFailTime: null, ...change } as WidgetSources;
}

function dataFor(current: () => WidgetSources | null): PackPlayData {
  return new PackPlayData(
    1,
    new Map(),
    new Map(),
    null,
    new Map(),
    new Map(Object.entries(performanceTrackSources(current))),
  );
}

const LINEAR = (t: number): number => t;

describe('the pp history', () => {
  it('starts at 0 for the pp and at the SS pp for the FC pp, and steps at each point', () => {
    const data = dataFor(() => sourcesOf({}));
    expect(data.valueAt('pp', 999)).toBe(0);
    expect(data.valueAt('pp', 2500)).toBe(50);
    expect(data.valueAt('pp.fcNow', 999)).toBe(300);
    expect(data.valueAt('pp.fcNow', 1000)).toBe(300);
    expect(data.valueAt('pp.fcNow', 2000)).toBe(280);
    expect(data.valueAt('pp.fcNow', 1e9)).toBe(280);
  });

  it('glides to each change when smoothed', () => {
    const data = dataFor(() => sourcesOf({}));
    // The pp rose by 40 at 2000: halfway through a 100 ms glide 20 of it is still to come.
    expect(data.lag('pp', 2050, 100, LINEAR)).toBeCloseTo(20);
    expect(data.lag('pp', 2100, 100, LINEAR)).toBeCloseTo(0);
    // The FC pp fell by 20 at 2000.
    expect(data.lag('pp.fcNow', 2050, 100, LINEAR)).toBeCloseTo(-10);
  });

  it('stops where the play is marked failed', () => {
    const data = dataFor(() => sourcesOf({ markedFailTime: 2500 }));
    expect(data.valueAt('pp', 9000)).toBe(50);
    expect(data.valueAt('pp.fcNow', 9000)).toBe(280);
    expect(data.lag('pp', 3050, 100, LINEAR)).toBe(0);
  });

  it('has no history while the points are not known, and has one when they arrive', () => {
    let current: WidgetSources | null = null;
    const data = dataFor(() => current);
    expect(data.valueAt('pp', 2500)).toBeNull();
    expect(data.lag('pp.fcNow', 2050, 100, LINEAR)).toBe(0);
    current = sourcesOf({ performance: null });
    expect(data.valueAt('pp', 2500)).toBeNull();
    current = sourcesOf({});
    expect(data.valueAt('pp', 2500)).toBe(50);
  });

  it('is made once for the same points and again for others', () => {
    const first = sourcesOf({});
    let current = first;
    const data = dataFor(() => current);
    // Other sources of the same points (a picture arrived): the track is the same one.
    const sources = performanceTrackSources(() => current);
    expect(sources.pp!()).toBe(sources.pp!());
    current = { ...first, playerName: 'other' };
    expect(data.valueAt('pp', 2500)).toBe(50);
    const before = sources.pp!();
    current = { ...first };
    expect(sources.pp!()).toBe(before);
    current = sourcesOf({ performance: { ...PERFORMANCE, points: [PERFORMANCE.points[0]!] } });
    expect(sources.pp!()).not.toBe(before);
    expect(data.valueAt('pp', 2500)).toBe(10);
  });

  it('agrees with the widgets at every time, before the first point and after a fail', () => {
    const live: LiveValues = {
      score: 0,
      accuracy: 1,
      combo: 0,
      maxCombo: 0,
      misses: 0,
      health: 1,
      grade: 'SS',
    };
    const times = [
      -1e9, 0, 500, 999, 1000, 1001, 1500, 1999, 2000, 2001, 2499, 2500, 2501, 2999, 3000, 3001,
      1e9,
    ];
    // Never failed, failed between two points, at a point, before the first point and after the last.
    for (const markedFailTime of [null, 2500, 2000, 500, 5000]) {
      const sources = sourcesOf({
        markedFailTime,
        client: 'lazer',
        clockRate: 1,
        firstObjectTime: 1000,
        lastObjectEnd: 3000,
        bpm: [],
        difficulty: null,
        boards: () => null,
      });
      const data = dataFor(() => sources);
      for (const time of times) {
        const frame = widgetFrameAt(sources, live, time);
        expect(data.valueAt('pp', time), `pp at ${time}, failed ${markedFailTime}`).toBe(
          frame.pp.current,
        );
        expect(data.valueAt('pp.fcNow', time), `fcNow at ${time}, failed ${markedFailTime}`).toBe(
          frame.pp.fcNow,
        );
      }
    }
  });
});
