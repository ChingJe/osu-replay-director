import { describe, expect, it } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import type { Beatmap } from '../src/beatmap/types.ts';
import { lastObjectEndTime } from '../src/objects/end-time.ts';
import {
  bSplineToPiecewiseLinear,
  catmullToPiecewiseLinear,
} from '../src/objects/path-approximator.ts';
import { processBeatmap } from '../src/objects/process.ts';
import {
  BeatmapTooLargeError,
  MAX_SLIDER_POINTS,
  SliderPointCount,
  checkPathSize,
} from '../src/objects/slider-limit.ts';
import type { Vec2 } from '../src/types.ts';

interface Curve {
  curve: string;
  slides?: number;
}

/** A beatmap of sliders without a length: every way to look at it builds their paths. */
function mapOf(curves: Curve[]): Beatmap {
  const hitObjects = curves.map(
    ({ curve, slides = 1 }, i) => `0,0,${1000 + i * 1000},2,0,${curve},${slides}`,
  );
  return parseBeatmap(osuFile({ hitObjects }), 'stable');
}

function times(count: number, curve: Curve): Curve[] {
  return Array.from({ length: count }, () => curve);
}

/** A path of 8,193 vertices, and about 700 ticks. */
const FAR: Curve = { curve: 'B|999999:0|0:999999' };
/** 9,001 points of a slider that goes back and forth. */
const REPEATING: Curve = { curve: 'L|1:0', slides: 9000 };

describe('the bound on the sliders of a beatmap', () => {
  it('counts the paths of all sliders', () => {
    const within = mapOf(times(100, FAR));
    expect(lastObjectEndTime(within)).toBeGreaterThan(1000);
    expect(processBeatmap(within).hitObjects).toHaveLength(100);
    const over = mapOf(times(Math.ceil(MAX_SLIDER_POINTS / 8193), FAR));
    expect(() => processBeatmap(over)).toThrow(BeatmapTooLargeError);
    expect(() => lastObjectEndTime(over)).toThrow(BeatmapTooLargeError);
  });

  it('counts their heads, ticks, repeats and tails', () => {
    const within = mapOf([...times(200, FAR), ...times(10, REPEATING)]);
    expect(processBeatmap(within).hitObjects).toHaveLength(210);
    const over = mapOf([...times(200, FAR), ...times(30, REPEATING)]);
    expect(() => processBeatmap(over)).toThrow(BeatmapTooLargeError);
  });

  it('allows exactly the bound', () => {
    const count = new SliderPointCount();
    count.add(MAX_SLIDER_POINTS);
    expect(() => count.add(1)).toThrow(BeatmapTooLargeError);
    expect(() => checkPathSize(MAX_SLIDER_POINTS)).not.toThrow();
    expect(() => checkPathSize(MAX_SLIDER_POINTS + 1)).toThrow(BeatmapTooLargeError);
  });

  it('stops a single path that is over it before the path is complete', () => {
    const points = (count: number): Vec2[] =>
      Array.from({ length: count }, (_, i) => ({
        x: i % 2 ? 999_999 : -999_999,
        y: i % 4 > 1 ? 999_999 : -999_999,
      }));
    expect(() => bSplineToPiecewiseLinear(points(1000), 4)).toThrow(BeatmapTooLargeError);
    expect(() => catmullToPiecewiseLinear(points(MAX_SLIDER_POINTS / 100 + 2))).toThrow(
      BeatmapTooLargeError,
    );
  });
});
