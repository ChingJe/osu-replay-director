/**
 * Which hit objects need display objects at a given time.
 *
 * Every object gets a fixed window `[start, end]` derived from the beatmap
 * alone (not from play state), wide enough to contain everything that can be
 * drawn for it. Start times are sorted like the objects; end times are not
 * (a long slider outlives the circles after it), so a running maximum of the
 * end times is kept for the binary search.
 */

import type { HitObject } from '@ord/core';
import { followPointPreempt } from './anim/follow-points.ts';
import { JUDGEMENT_DURATION } from './anim/judgement.ts';

export interface LifetimeWindows {
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  /** `maxEnds[i]` = max of `ends[0..i]`; non-decreasing. */
  readonly maxEnds: Float64Array;
}

export interface IndexRange {
  /** First candidate index. */
  lo: number;
  /** One past the last candidate index. */
  hi: number;
}

/**
 * @param starts Window starts in object order. They are expected to be
 *   non-decreasing; where they are not (objects overlapping in time), earlier
 *   starts are lowered to restore the order, which only widens those windows.
 *   The array is modified in place.
 * @param ends Window ends, same length. An end of `-Infinity` makes a window that is never alive.
 */
export function createLifetimeWindows(starts: Float64Array, ends: Float64Array): LifetimeWindows {
  for (let i = starts.length - 2; i >= 0; i--) {
    if (starts[i]! > starts[i + 1]!) starts[i] = starts[i + 1]!;
  }
  const maxEnds = new Float64Array(ends.length);
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < ends.length; i++) {
    if (ends[i]! > max) max = ends[i]!;
    maxEnds[i] = max;
  }
  return { starts, ends, maxEnds };
}

/** First index whose value is >= `value` in a non-decreasing array (array length when none). */
function lowerBound(values: Float64Array, value: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index whose value is > `value` in a non-decreasing array. */
function upperBound(values: Float64Array, value: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid]! <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Narrows the objects that can be alive at `time` to `[out.lo, out.hi)`.
 * Indices inside the range must still be checked with {@link isAlive}; no
 * index outside the range is alive.
 */
export function aliveRange(windows: LifetimeWindows, time: number, out: IndexRange): IndexRange {
  out.lo = lowerBound(windows.maxEnds, time);
  out.hi = Math.max(out.lo, upperBound(windows.starts, time));
  return out;
}

export function isAlive(windows: LifetimeWindows, index: number, time: number): boolean {
  return windows.starts[index]! <= time && time <= windows.ends[index]!;
}

// ---- Windows of a beatmap ----------------------------------------------

/** Whether follow points are drawn from `previous` to `next`: same combo, no spinner involved. */
export function hasFollowPoints(previous: HitObject, next: HitObject): boolean {
  return previous.kind !== 'spinner' && next.kind !== 'spinner' && !next.newCombo;
}

/**
 * How long before an object starts to appear its view is created. Slider
 * bodies are rendered to their textures at that moment, ahead of being shown.
 */
export const VIEW_LEAD_TIME = 150;
/** Extra time a view is kept after the last thing it can show has ended. */
const VIEW_TRAIL_TIME = 50;
/**
 * Lifetime window of every hit object: from shortly before it starts to
 * appear until its judgement sprite is certainly gone. The latest an object
 * can be judged is its end plus the 50 window (a missed circle).
 */
export function objectLifetimes(
  objects: readonly HitObject[],
  preempt: number,
  hitWindow50: number,
): LifetimeWindows {
  const starts = new Float64Array(objects.length);
  const ends = new Float64Array(objects.length);
  for (let i = 0; i < objects.length; i++) {
    const object = objects[i]!;
    starts[i] = object.time - preempt - VIEW_LEAD_TIME;
    ends[i] = object.endTime + hitWindow50 + JUDGEMENT_DURATION + VIEW_TRAIL_TIME;
  }
  return createLifetimeWindows(starts, ends);
}

/**
 * Lifetime window of the follow points between object `i` and `i + 1`, at
 * index `i`. Pairs without follow points get a window that is never alive.
 */
export function followPointLifetimes(
  objects: readonly HitObject[],
  preempt: number,
  fadeIn: number,
): LifetimeWindows {
  const count = Math.max(0, objects.length - 1);
  const starts = new Float64Array(count);
  const ends = new Float64Array(count);
  const lead = followPointPreempt(preempt);
  for (let i = 0; i < count; i++) {
    const previous = objects[i]!;
    const next = objects[i + 1]!;
    starts[i] = previous.endTime - lead;
    ends[i] = hasFollowPoints(previous, next) ? next.time + fadeIn : Number.NEGATIVE_INFINITY;
  }
  return createLifetimeWindows(starts, ends);
}
