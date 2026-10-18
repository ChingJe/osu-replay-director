/**
 * Passive health drain happens during play but not in breaks. These helpers
 * measure time within the stretches where it happens.
 */

/** A stretch of beatmap time, `start` inclusive to `end` exclusive. */
export interface TimeRange {
  start: number;
  end: number;
}

/**
 * The stretches of time in which health drains passively: from `start` to
 * `end` without the breaks. The result is sorted and free of overlaps.
 */
export function drainRanges(
  start: number,
  end: number,
  breaks: readonly Readonly<{ startTime: number; endTime: number }>[],
): TimeRange[] {
  let ranges: TimeRange[] = end > start ? [{ start, end }] : [];
  for (const period of breaks) {
    if (!(period.endTime > period.startTime)) continue;
    const next: TimeRange[] = [];
    for (const range of ranges) {
      if (period.endTime <= range.start || period.startTime >= range.end) {
        next.push(range);
        continue;
      }
      if (period.startTime > range.start) next.push({ start: range.start, end: period.startTime });
      if (period.endTime < range.end) next.push({ start: period.endTime, end: range.end });
    }
    ranges = next;
  }
  return ranges;
}

/** Total length of the parts of `ranges` (sorted, disjoint) that lie between `from` and `to`. */
export function timeWithinRanges(ranges: readonly TimeRange[], from: number, to: number): number {
  let total = 0;
  for (const range of ranges) {
    if (range.start >= to) break;
    const overlap = Math.min(to, range.end) - Math.max(from, range.start);
    if (overlap > 0) total += overlap;
  }
  return total;
}

/**
 * The time at which `amount` milliseconds inside `ranges` have passed since
 * `from`, or null when the ranges end before that.
 */
export function timeAfterWithinRanges(
  ranges: readonly TimeRange[],
  from: number,
  amount: number,
): number | null {
  let remaining = amount;
  for (const range of ranges) {
    if (range.end <= from) continue;
    const start = Math.max(from, range.start);
    const available = range.end - start;
    if (available >= remaining) return start + remaining;
    remaining -= available;
  }
  return null;
}
