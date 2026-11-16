/**
 * The roll-up of the legacy skin's score counter: the number shown moves to
 * a new score instead of jumping.
 *
 * lazer's counter follows osu!lazer's `RollingCounter` and
 * `LegacyScoreCounter` (a transform to the new value over a second with
 * `Easing.Out`; a new value before the last roll ends starts a new roll from
 * the number shown at that moment) (Copyright (c) ppy Pty Ltd, MIT Licence;
 * see THIRD_PARTY_NOTICES.md). Its roll matches recordings of lazer's own
 * counter.
 *
 * stable's counter is faster: in recordings of stable the gap to the score
 * shrinks by about 0.425 every 50 ms, whatever the size of the gap, which is
 * an exponential approach with a time constant of 58 ms.
 *
 * The roll of a whole play is worked out once from the score's changes
 * (`ScoreRoll`) and looked up by time, so it is the same however the
 * playback got to a time: playing on, seeking or going backwards.
 */

import type { RulesClient, ValueEntry } from '@ord/core';
import { easeOutQuad, progress } from './easing.ts';

/** How long the legacy score counter takes to roll to a new score (`LegacyScoreCounter.RollingDuration`). */
export const SCORE_ROLL_DURATION = 1000;

/**
 * The time constant (ms) of stable's roll: the gap to the score is multiplied by `exp(-t / 58)`
 * after `t` ms (measured on stable's counter: a gap of 1765 became 742 in 50 ms, then 339 once a
 * score of 30 came in between, then 144 and 73).
 */
export const STABLE_ROLL_TIME_CONSTANT = 58;
// Stable's roll runs in real time: at DT (a recording of HDDT) the gap shrank by 0.75 every
// 25 beatmap ms, the same 0.425 per 50 real ms as at normal speed. lazer's runs on the gameplay
// clock, in beatmap time.
/** Changes older than this many time constants have decayed to nothing. */
const STABLE_REACH = 12;

/** The rolls of one play: roll `i` starts at `times[i]`, from `from[i]` to `to[i]`. */
export interface ScoreRoll {
  readonly client: RulesClient;
  /** Stable's time constant in beatmap ms: `STABLE_ROLL_TIME_CONSTANT` real ms at the play's rate. */
  readonly tau: number;
  readonly times: readonly number[];
  readonly from: readonly number[];
  readonly to: readonly number[];
}

/** The value of a lazer roll at `time`: not yet rounded. */
function rollValue(from: number, to: number, start: number, time: number): number {
  return from + (to - from) * easeOutQuad(progress(time, start, SCORE_ROLL_DURATION));
}

/**
 * The rolls of a score that takes each of `changes` (in time order) from its time on, from 0,
 * as `client`'s counter rolls: for stable `from` is not used, the gap of each change decays on its
 * own.
 */
export function buildScoreRoll(
  changes: readonly ValueEntry[],
  client: RulesClient,
  clockRate: number,
): ScoreRoll {
  const times: number[] = [];
  const from: number[] = [];
  const to: number[] = [];
  let shown = 0;
  for (const change of changes) {
    // lazer cuts the previous roll where it is: the new one starts from the number shown there.
    if (client === 'lazer' && times.length > 0) {
      const last = times.length - 1;
      shown = rollValue(from[last]!, to[last]!, times[last]!, change.time);
    }
    times.push(change.time);
    from.push(shown);
    to.push(change.value);
  }
  return { client, tau: STABLE_ROLL_TIME_CONSTANT * clockRate, times, from, to };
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
  if (roll.client === 'lazer') {
    return Math.round(rollValue(roll.from[index]!, roll.to[index]!, roll.times[index]!, time));
  }
  // stable: each change's gap decays by itself, so the number is the score less what is left of
  // the recent changes' gaps.
  let gap = 0;
  for (let i = index; i >= 0; i--) {
    const age = time - roll.times[i]!;
    if (age > STABLE_REACH * roll.tau) break;
    const before = i > 0 ? roll.to[i - 1]! : 0;
    gap += (roll.to[i]! - before) * Math.exp(-age / roll.tau);
  }
  return Math.round(roll.to[index]! - gap);
}
