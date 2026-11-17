/**
 * What the HUD shows at a beatmap time, looked up in the records of a play
 * (`recordPlay`, `recordKeys`) by binary search: the same at a time however
 * the playback got there (playing on, seeking, going backwards). Everything
 * that happened at a time counts at that time, as the engine has it once it
 * has processed that time.
 */

import type { HitCounts } from '../rules/results.ts';
import type { KeyPress, KeyRecord } from './key-record.ts';
import type { HitRecord, PlayRecord } from './play-record.ts';

/** How many entries of `items` (in order of `timeOf`) are at or before `time`. */
function countUpTo<T>(items: readonly T[], time: number, timeOf: (item: T) => number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (timeOf(items[middle]!) <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

const hitTime = (hit: HitRecord): number => hit.time;

/** The unstable rate of the hits up to `time`; null before the first hit. */
export function unstableRate(record: PlayRecord, time: number): number | null {
  const count = countUpTo(record.hits, time, hitTime);
  return count === 0 ? null : record.unstableRates[count - 1]!;
}

/**
 * The hits up to `time` that are less than `windowMs` (beatmap ms) old, the
 * latest first, at most `max` of them.
 */
export function recentHits(
  record: PlayRecord,
  time: number,
  windowMs: number,
  max: number,
): readonly HitRecord[] {
  const recent: HitRecord[] = [];
  for (let index = countUpTo(record.hits, time, hitTime) - 1; index >= 0; index--) {
    const hit = record.hits[index]!;
    if (recent.length >= max || time - hit.time >= windowMs) break;
    recent.push(hit);
  }
  return recent;
}

/**
 * Where the hit error meter's arrow is at `time` (beatmap ms, negative when early): each hit sends
 * it from where it is towards the moving average of the errors so far (`PlayRecord.averages`),
 * taking `moveMs` (beatmap ms) with an ease-out curve, as osu!lazer's `MoveToX(..., Easing.Out)`.
 */
export function hitErrorAverageAt(record: PlayRecord, time: number, moveMs: number): number {
  const arrowAfter = (index: number, at: number): number => {
    if (index < 0) return 0;
    const target = record.averages[index]!;
    const progress = moveMs > 0 ? (at - record.hits[index]!.time) / moveMs : 1;
    if (progress >= 1) return target;
    const from = arrowAfter(index - 1, record.hits[index]!.time);
    return from + (target - from) * (progress * (2 - progress));
  };
  return arrowAfter(countUpTo(record.hits, time, hitTime) - 1, time);
}

const NO_COUNTS: Readonly<HitCounts> = Object.freeze({
  count300: 0,
  count100: 0,
  count50: 0,
  countMiss: 0,
});

/** The 300s, 100s, 50s and misses up to `time`. */
export function countsAt(record: PlayRecord, time: number): Readonly<HitCounts> {
  const count = countUpTo(record.counts, time, (entry) => entry.time);
  return count === 0 ? NO_COUNTS : record.counts[count - 1]!.counts;
}

/** The keys at a time: which are held, and the presses counted so far. */
export interface KeyState {
  readonly down: readonly [boolean, boolean];
  readonly counts: readonly [number, number];
}

const pressTime = (press: KeyPress): number => press.down;

/** The keys at `time`: a key is held from its press up to, not with, its release. */
export function keyStateAt(record: KeyRecord, time: number): KeyState {
  const state = (presses: readonly KeyPress[]): [boolean, number] => {
    const count = countUpTo(presses, time, pressTime);
    if (count === 0) return [false, 0];
    const last = presses[count - 1]!;
    return [time < last.up, last.count];
  };
  const [leftDown, leftCount] = state(record.presses[0]);
  const [rightDown, rightCount] = state(record.presses[1]);
  return { down: [leftDown, rightDown], counts: [leftCount, rightCount] };
}
