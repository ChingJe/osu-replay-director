/**
 * The simplified health model. Health runs from 0 to 1 and starts at 1.
 *
 * Every constant of the model is in `HEALTH_CONSTANTS`; they are initial
 * values meant to be tuned by feel.
 */

import type { HitResult } from './scoring.ts';

export const HEALTH_CONSTANTS = {
  /** Health at the start of play. */
  initial: 1,
  /** Passive drain per second: `drainBase + drainPerHp * HP`. */
  drainBase: 0.015,
  drainPerHp: 0.005,
  /** Gains are scaled by `g = 1 - gainReductionPerHp * HP`. */
  gainReductionPerHp: 0.05,
  /** Gain of a 300, times `g`. */
  gain300: 0.05,
  /** Gain of a 100, times `g`. */
  gain100: 0.025,
  /** Gain of a 50, times `g`. */
  gain50: 0.005,
  /** Loss of a miss: `missBase + missPerHp * HP`. */
  missBase: 0.04,
  missPerHp: 0.012,
  /** Gain of a hit slider head, tick or repeat, times `g`. */
  sliderPointGain: 0.015,
  /** Loss of a missed slider head, tick or repeat: `sliderPointMissBase + sliderPointMissPerHp * HP`. */
  sliderPointMissBase: 0.02,
  sliderPointMissPerHp: 0.006,
} as const;

/** Health lost per millisecond of drain time. */
export function healthDrainPerMs(hpDrainRate: number): number {
  return (HEALTH_CONSTANTS.drainBase + HEALTH_CONSTANTS.drainPerHp * hpDrainRate) / 1000;
}

/** The factor `g` applied to every health gain. */
export function healthGainFactor(hpDrainRate: number): number {
  return 1 - HEALTH_CONSTANTS.gainReductionPerHp * hpDrainRate;
}

/** Health change of the result of a circle, a whole slider or a spinner. */
export function healthChangeForResult(result: HitResult, hpDrainRate: number): number {
  const c = HEALTH_CONSTANTS;
  switch (result) {
    case 300:
      return c.gain300 * healthGainFactor(hpDrainRate);
    case 100:
      return c.gain100 * healthGainFactor(hpDrainRate);
    case 50:
      return c.gain50 * healthGainFactor(hpDrainRate);
    case 0:
      return -(c.missBase + c.missPerHp * hpDrainRate);
  }
}

/**
 * Health change of a slider head, tick or repeat. The slider tail is not part
 * of the model and never changes health.
 */
export function healthChangeForSliderPoint(hit: boolean, hpDrainRate: number): number {
  const c = HEALTH_CONSTANTS;
  return hit
    ? c.sliderPointGain * healthGainFactor(hpDrainRate)
    : -(c.sliderPointMissBase + c.sliderPointMissPerHp * hpDrainRate);
}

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
