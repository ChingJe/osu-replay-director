/**
 * The whole milliseconds stable judges slider and spinner times at.
 *
 * Stable keeps object times in whole milliseconds. A slider's scoring
 * points and end are sums of floating-point durations that it truncates,
 * and replays show that a time which is exactly a whole millisecond in
 * exact arithmetic lands one millisecond earlier: the sums come out just
 * below it. So a slider time `t` becomes the last whole millisecond before
 * `t`. (Spinner and circle times come from the file and are whole already.)
 */

import type { HitObject } from '../../objects/types.ts';

/** The last whole millisecond strictly before `time`. */
export function stableSliderTime(time: number): number {
  return Math.ceil(time) - 1;
}

/** When stable ends an object: a slider's end as `stableSliderTime`, otherwise its end truncated. */
export function stableEndTime(object: HitObject): number {
  return object.kind === 'slider' ? stableSliderTime(object.endTime) : Math.trunc(object.endTime);
}
