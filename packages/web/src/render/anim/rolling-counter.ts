/**
 * The roll-up of the legacy skin's score counter: the number shown moves to
 * a new score over a second, easing out, instead of jumping.
 *
 * Follows osu!lazer's `RollingCounter` and `LegacyScoreCounter` (a transform
 * to the new value over `RollingDuration` with `Easing.Out`; a new value
 * before the last roll ends starts a new roll from the number shown at that
 * moment) (Copyright (c) ppy Pty Ltd, MIT Licence; see
 * THIRD_PARTY_NOTICES.md).
 *
 * The roll of a whole play is worked out once from the score's changes
 * (`ScoreRoll`) and looked up by time, so it is the same however the
 * playback got to a time: playing on, seeking or going backwards.
 */

import type { ValueEntry } from '@ord/core';
import { easeOutQuad, progress } from './easing.ts';

/** How long the legacy score counter takes to roll to a new score (`LegacyScoreCounter.RollingDuration`). */
export const SCORE_ROLL_DURATION = 1000;

/** The rolls of one play: roll `i` starts at `times[i]`, from `from[i]` to `to[i]`. */
export interface ScoreRoll {
  readonly times: readonly number[];
  readonly from: readonly number[];
  readonly to: readonly number[];
}

/** The value of a roll at `time`: not yet rounded. */
function rollValue(from: number, to: number, start: number, time: number): number {
  return from + (to - from) * easeOutQuad(progress(time, start, SCORE_ROLL_DURATION));
}

/** The rolls of a score that takes each of `changes` (in time order) from its time on, from 0. */
export function buildScoreRoll(changes: readonly ValueEntry[]): ScoreRoll {
  const times: number[] = [];
  const from: number[] = [];
  const to: number[] = [];
  let shown = 0;
  for (const change of changes) {
    // The previous roll is cut where it is: the new one starts from the number shown there.
    if (times.length > 0) {
      const last = times.length - 1;
      shown = rollValue(from[last]!, to[last]!, times[last]!, change.time);
    }
    times.push(change.time);
    from.push(shown);
    to.push(change.value);
  }
  return { times, from, to };
}

/** The number the counter shows at `time`, a whole number. */
export function scoreRollAt(roll: ScoreRoll, time: number): number {
  let low = 0;
  let high = roll.times.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (roll.times[middle]! <= time) low = middle + 1;
    else high = middle;
  }
  if (low === 0) return 0;
  const index = low - 1;
  return Math.round(rollValue(roll.from[index]!, roll.to[index]!, roll.times[index]!, time));
}
