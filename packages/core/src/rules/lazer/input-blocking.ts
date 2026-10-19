/**
 * Lazer's Alternate and Single Tap: clicks with the wrong key do not reach
 * the objects (the key still counts as held for sliders and spinners).
 *
 * Ported from osu!lazer's `InputBlockingMod`, `OsuModAlternate` and
 * `OsuModSingleTap` (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT
 * Licence).
 */

import type { HitObject, ProcessedBeatmap } from '../../objects/types.ts';
import type { InputSource } from '../../types.ts';
import type { ClickFilter, HitWindows } from '../types.ts';

/** A stretch of time, both ends included. */
interface Period {
  readonly start: number;
  readonly end: number;
}

/**
 * When any key is fine and the last key is forgotten: up to 1 ms before
 * the first object can be judged, and from the start of each break to 1 ms
 * before the first object after it can be. A circle can be judged from its
 * time minus its 50 window; a slider or spinner, whose own hit windows are
 * empty in lazer, from its time.
 */
function freePeriods(beatmap: ProcessedBeatmap, hitWindows: Readonly<HitWindows>): Period[] {
  const objects = beatmap.hitObjects;
  const first = objects[0];
  if (first === undefined) return [];
  const freeUntil = (object: HitObject): number =>
    object.time - (object.kind === 'circle' ? hitWindows.hit50 : 0) - 1;
  const periods: Period[] = [{ start: Number.NEGATIVE_INFINITY, end: freeUntil(first) }];
  for (const period of beatmap.breaks) {
    const next = objects.find((object) => object.time >= period.endTime);
    if (next !== undefined) periods.push({ start: period.startTime, end: freeUntil(next) });
  }
  return periods;
}

/**
 * The filter of Alternate (`alternate`: a key may not click twice in a
 * row) or Single Tap (one key only, the first one used).
 */
export function inputBlockingFilter(
  beatmap: ProcessedBeatmap,
  hitWindows: Readonly<HitWindows>,
  alternate: boolean,
): ClickFilter {
  const periods = freePeriods(beatmap, hitWindows);
  let last: InputSource | null = null;
  let lastTime = Number.NEGATIVE_INFINITY;
  return {
    accepts(source, time) {
      // Lazer forgets the key at any update in a free period.
      if (periods.some((period) => period.start <= time && period.end >= lastTime)) last = null;
      lastTime = time;
      if (periods.some((period) => period.start <= time && time <= period.end)) return true;
      const valid = alternate ? last !== source : last === null || last === source;
      if (valid) last = source;
      return valid;
    },
  };
}
