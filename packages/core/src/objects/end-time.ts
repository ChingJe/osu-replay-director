/**
 * The end of a beatmap's last object, without processing the beatmap. `processBeatmap` builds
 * every slider's path, events, stacking, combos and hit sounds; the end only needs the objects'
 * times and the paths' lengths, and of those only the sliders that could end last.
 */

import type { Beatmap, SliderData } from '../beatmap/types.ts';
import {
  ZERO_LENGTH_EPSILON,
  buildSliderPath,
  clampedSettings,
  formatTimeOffset,
} from './process.ts';
import { computeSliderTiming } from './slider-events.ts';
import { SliderPointCount } from './slider-limit.ts';
import { createTimingLookup } from './timing.ts';

/**
 * The largest `endTime` among the hit objects `processBeatmap(beatmap, { mods: [] })` builds
 * (0 without objects); the same value, computed from the objects' times and the sliders' path
 * lengths.
 *
 * A slider's path is never longer than its declared length (it is cut to it, or kept shorter
 * when it cannot be extended), so the declared length gives an upper bound of the slider's end.
 * Sliders are tried from the highest bound down, building the real path of each, until the best
 * end found reaches the next bound: normally that is the last slider alone. Sliders without a
 * declared length have no bound and are always built. Throws `BeatmapTooLargeError` when the
 * paths built are too large together.
 */
export function lastObjectEndTime(beatmap: Beatmap): number {
  const offset = formatTimeOffset(beatmap.formatVersion);
  const timing = createTimingLookup(beatmap.timingPoints, offset);
  const { sliderMultiplier, sliderTickRate } = clampedSettings(beatmap.difficulty);

  let end = 0;
  const sliders: { data: SliderData; time: number; velocity: number; bound: number }[] = [];
  for (const data of beatmap.hitObjects) {
    const time = data.time + offset;
    if (data.kind === 'circle') {
      end = Math.max(end, time);
    } else if (data.kind === 'spinner') {
      end = Math.max(end, time, data.endTime + offset);
    } else {
      end = Math.max(end, time);
      const { velocity } = computeSliderTiming({
        beatLength: timing.timingPointAt(time).beatLength,
        sliderVelocity: timing.sliderVelocityAt(time),
        sliderMultiplier,
        sliderTickRate,
        formatVersion: beatmap.formatVersion,
      });
      const declared = time + (data.slides * data.length) / velocity;
      // No usable declared length (or a value that is not a number): no bound, always built.
      const bound =
        data.length > 0 && Number.isFinite(declared) ? declared : Number.POSITIVE_INFINITY;
      sliders.push({ data, time, velocity, bound });
    }
  }

  sliders.sort((a, b) => b.bound - a.bound);
  const sliderPoints = new SliderPointCount();
  for (const slider of sliders) {
    if (slider.bound <= end) break;
    const { data, time, velocity } = slider;
    const path = buildSliderPath(data, beatmap.formatVersion, false, false);
    sliderPoints.add(path.points.length);
    const slides = path.length <= ZERO_LENGTH_EPSILON ? 1 : data.slides;
    end = Math.max(end, time + (slides * path.length) / velocity);
  }
  return end;
}
