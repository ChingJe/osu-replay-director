/** Lookups in lists of timed entries (in time order) that the widgets read every frame. */

/**
 * The last entry of `entries` (in time order) whose time is at or before `time`; undefined
 * when there is none. Of entries at the same time, the last one.
 */
export function lastAtOrBefore<T extends { readonly time: number }>(
  entries: readonly T[],
  time: number,
): T | undefined {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (entries[middle]!.time <= time) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? undefined : entries[low - 1];
}
