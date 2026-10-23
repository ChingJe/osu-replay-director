/**
 * What the player's timeline shows besides the playhead: how many objects
 * there are along the beatmap (the density graph) and where the breaks are.
 * Pure, so that it can be tested.
 */

import type { ProcessedBeatmap } from '@ord/core';
import { timelineFraction } from './controls.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';

/**
 * The number of objects starting in each of `bins` equal parts of the
 * timeline, scaled so that the fullest part is 1. All zeros when there are no
 * objects in the range.
 */
export function objectDensity(
  beatmap: ProcessedBeatmap,
  range: TimelineRange,
  bins: number,
): number[] {
  const count = Math.max(1, Math.floor(bins));
  const values = new Array<number>(count).fill(0);
  for (const object of beatmap.hitObjects) {
    if (object.time < range.start || object.time > range.end) continue;
    const bin = Math.min(count - 1, Math.floor(timelineFraction(object.time, range) * count));
    values[bin]! += 1;
  }
  const max = Math.max(...values);
  return max > 0 ? values.map((value) => value / max) : values;
}

/** A break as a part of the timeline, in fractions 0–1 of its span. */
export interface TimelineSpan {
  readonly left: number;
  readonly width: number;
}

/** The breaks of the beatmap that lie (partly) on the timeline. */
export function breakSpans(beatmap: ProcessedBeatmap, range: TimelineRange): TimelineSpan[] {
  const spans: TimelineSpan[] = [];
  for (const period of beatmap.breaks) {
    const left = timelineFraction(period.startTime, range);
    const right = timelineFraction(period.endTime, range);
    if (right > left) spans.push({ left, width: right - left });
  }
  return spans;
}
