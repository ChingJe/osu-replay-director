/** Lookups in lists of timed entries (in time order) that the widgets read every frame. */

import { partitionPoint } from '../math.ts';

/**
 * The last entry of `entries` (in time order) whose time is at or before `time`; undefined
 * when there is none. Of entries at the same time, the last one.
 */
export function lastAtOrBefore<T extends { readonly time: number }>(
  entries: readonly T[],
  time: number,
): T | undefined {
  return entries[partitionPoint(entries.length, (index) => entries[index]!.time <= time) - 1];
}
