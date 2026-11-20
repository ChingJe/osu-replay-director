/**
 * How fast a key is being pressed, for the `k1.bpm` and `k2.bpm` values of the style pack format.
 * A pure function of the key's presses and the time, so any time gives the same number however
 * it was reached.
 *
 * The rule, in real milliseconds (beatmap time divided by the rate, so a play with a speed mod
 * shows the speed that is heard):
 *
 * 1. The key's presses at or before the time form runs: two neighbouring presses more than
 *    {@link BREAK_MS} apart belong to different runs; the newest press ends the current run.
 * 2. The interval is the mean of the last {@link MOST_INTERVALS} intervals of the current run
 *    (the times between neighbouring presses); a run of one press has none, so the value is 0.
 * 3. A key that has not been pressed for more than {@link BREAK_MS} reads 0.
 * 4. A key idle for less than that but longer than its usual interval counts that idle time as
 *    its interval, so the number falls continuously while no press comes.
 * 5. The value is the presses per minute, 60000 / interval, halved: the speed in half beats.
 *    Two keys alternating 1/4 notes at 200 BPM show 200 each, and so does one key tapping 1/2
 *    notes at 200 BPM.
 */

import type { KeyPairPresses } from '../hud/key-record.ts';

/** A longer pause than this (real ms) ends a run of presses, and a key idle that long reads 0. */
const BREAK_MS = 1000;

/** How many of the newest intervals of a run the speed is the mean of. */
const MOST_INTERVALS = 4;

/**
 * The speed of key `key` (0 the left, 1 the right) at `time` (beatmap ms), in half-beat BPM,
 * given the presses of the play (beatmap ms, in order) and `rate`, the beatmap ms per real ms.
 * A press counts from the moment the key goes down; one still held, or released, counts the
 * same. 0 for a key with no recent presses.
 */
export function keyBpmAt(presses: KeyPairPresses, key: 0 | 1, time: number, rate: number): number {
  const list = presses[key];
  const last = lastDownAtOrBefore(list, time);
  if (last < 0) return 0;
  const idle = (time - list[last]!.down) / rate;
  if (idle > BREAK_MS) return 0;
  let total = 0;
  let intervals = 0;
  for (let at = last; at > 0 && intervals < MOST_INTERVALS; at--) {
    const gap = (list[at]!.down - list[at - 1]!.down) / rate;
    if (gap > BREAK_MS) break;
    // Presses at one instant are not an interval; they would give an infinite speed.
    if (gap === 0) continue;
    total += gap;
    intervals++;
  }
  if (intervals === 0) return 0;
  // The interval is the mean of the run's last intervals, or the time since the newest press
  // when that is longer: the number falls while the key is not pressed.
  const interval = Math.max(total / intervals, idle);
  return interval > 0 ? 60_000 / interval / 2 : 0;
}

/** The place of the last press that went down at or before `time`; -1 when none did. */
function lastDownAtOrBefore(list: KeyPairPresses[number], time: number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (list[middle]!.down <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
