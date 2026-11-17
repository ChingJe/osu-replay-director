/**
 * Which of a beatmap's breaks count as breaks while playing. The file may list short gaps;
 * osu!lazer's `BreakPeriod.HasEffect` (MIT licence) treats only those of at least
 * {@link MIN_BREAK_DURATION} as breaks: they show the break overlay and the counting of key
 * presses stops in them.
 */

import type { BreakPeriod } from '../beatmap/types.ts';

/** Shorter breaks are not breaks (lazer's `BreakPeriod.MIN_BREAK_DURATION`), ms. */
export const MIN_BREAK_DURATION = 650;

/** The breaks of `breaks` that last long enough to count, in the order given. */
export function effectiveBreaks(breaks: readonly Readonly<BreakPeriod>[]): BreakPeriod[] {
  return breaks
    .filter((period) => period.endTime - period.startTime >= MIN_BREAK_DURATION)
    .map((period) => ({ startTime: period.startTime, endTime: period.endTime }));
}
