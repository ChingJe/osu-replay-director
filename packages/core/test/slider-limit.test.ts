import { describe, expect, it } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import type { Beatmap } from '../src/beatmap/types.ts';
import { lastObjectEndTime } from '../src/objects/end-time.ts';
import { processBeatmap } from '../src/objects/process.ts';
import {
  BeatmapTooLargeError,
  MAX_SLIDER_POINTS,
  SliderPointCount,
  checkPathSize,
} from '../src/objects/slider-limit.ts';

/** A beatmap of one straight slider for each number of points. */
function mapOf(...pointCounts: number[]): Beatmap {
  const hitObjects = pointCounts.map((count, i) => {
    const points = Array.from({ length: count }, (_, n) => `${n % 2}:1`);
    return `0,0,${1000 + i * 1000},2,0,L|${points.join('|')},1`;
  });
  return parseBeatmap(osuFile({ hitObjects }), 'stable');
}

describe('the bound on the sliders of a beatmap', () => {
  it('counts the sliders of a beatmap together', () => {
    const within = mapOf(1000, 1000);
    expect(processBeatmap(within).hitObjects).toHaveLength(2);
    expect(lastObjectEndTime(within)).toBeGreaterThan(1000);
    const half = MAX_SLIDER_POINTS / 2;
    const over = mapOf(half, half);
    expect(() => processBeatmap(over)).toThrow(BeatmapTooLargeError);
    expect(() => lastObjectEndTime(over)).toThrow(BeatmapTooLargeError);
  });

  it('allows exactly the bound', () => {
    const count = new SliderPointCount();
    count.add(MAX_SLIDER_POINTS);
    expect(() => count.add(1)).toThrow(BeatmapTooLargeError);
    expect(() => checkPathSize(MAX_SLIDER_POINTS)).not.toThrow();
    expect(() => checkPathSize(MAX_SLIDER_POINTS + 1)).toThrow(BeatmapTooLargeError);
  });
});
