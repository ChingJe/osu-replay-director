/**
 * What a spinner asks for and gives under stable's rules. Stable counts
 * half rotations: a spinner of `d` milliseconds needs
 * `trunc(d / 1000 * DifficultyRange(OD, 3, 5, 7.5))` of them, where `d` is
 * the difference of its whole-millisecond end and start.
 *
 * The half-rotation requirement also appears in osu!lazer's
 * `OsuLegacyScoreSimulator` (Copyright (c) ppy Pty Ltd, MIT Licence); the
 * thresholds and the scoring below follow the documented behaviour of
 * stable and were confirmed against its replays (see the replay
 * verification tool).
 */

import type { Spinner } from '../../objects/types.ts';
import { difficultyRange } from '../../beatmap/difficulty.ts';
import type { BaseResult } from '../results.ts';

/** Half rotations per second a spinner asks for at OD 0, 5 and 10; linear in between. */
const HALF_SPINS_PER_SECOND = [3, 5, 7.5] as const;

/**
 * After this many half rotations beyond the requirement, every second half
 * rotation is a bonus.
 */
const BONUS_AFTER = 3;

/** Points of a scoring full rotation. */
export const SPINNER_SPIN_SCORE = 100;
/** Additional points of a bonus rotation. */
export const SPINNER_BONUS_SCORE = 1000;

/** How a spinner is judged from its counted half rotations. */
export interface SpinnerRequirement {
  /** Half rotations a spinner of this length needs (the base of the thresholds). */
  readonly halfSpins: number;
  /** The count of half rotations at which the spinner shows as cleared. */
  readonly clearAt: number;
  /** Result of a spinner that ends with `count` half rotations counted. */
  result(count: number): BaseResult;
}

/**
 * A spinner's length as stable measures it: the difference of its end and
 * start, each truncated to whole milliseconds. Its requirement, its speed
 * smoothing and the drain simulation all use this one value.
 */
export function spinnerDuration(spinner: Pick<Spinner, 'time' | 'endTime'>): number {
  return Math.trunc(spinner.endTime) - Math.trunc(spinner.time);
}

/** Half rotations a spinner of `duration` whole milliseconds needs at the given OD. */
export function spinnerHalfSpins(duration: number, overallDifficulty: number): number {
  const [od0, od5, od10] = HALF_SPINS_PER_SECOND;
  const perSecond = difficultyRange(Math.fround(overallDifficulty), od0, od5, od10);
  return Math.max(0, Math.trunc((duration / 1000) * perSecond));
}

/**
 * The requirement of a spinner of `duration` whole milliseconds. With `R`
 * half rotations needed and `N` counted:
 *
 * - Current rules: 300 for `N >= R + 1` (or `R = 0`), 100 for `N >= R - 1`,
 *   50 for `N >= trunc(R / 4)`, otherwise a miss; cleared at `R`.
 * - `oldThresholds` (builds before 2019-05-10): 300 for `N >= R + 2`, 100
 *   for `N >= R + 1`, 50 for `N >= R`; cleared at `R + 1`.
 */
export function spinnerRequirement(
  duration: number,
  overallDifficulty: number,
  oldThresholds: boolean,
): SpinnerRequirement {
  const halfSpins = spinnerHalfSpins(duration, overallDifficulty);
  const [great, ok, meh] = oldThresholds
    ? [halfSpins + 2, halfSpins + 1, halfSpins]
    : [halfSpins + 1, halfSpins - 1, Math.trunc(halfSpins / 4)];
  return {
    halfSpins,
    clearAt: oldThresholds ? halfSpins + 1 : halfSpins,
    result: (count) => {
      if ((!oldThresholds && halfSpins === 0) || count >= great) return 300;
      if (count >= ok) return 100;
      if (count >= meh) return 50;
      return 0;
    },
  };
}

/**
 * What the `count`-th counted half rotation of a spinner that needs
 * `halfSpins` gives: from the second on, every second one scores
 * (`'spin'`, 100 points); once the count is past `halfSpins + 3`, every
 * second one counted from `halfSpins + 3` is a bonus instead (`'bonus'`,
 * 100 + 1000 points) and the others score as before. `null` for one that
 * gives nothing.
 */
export function halfSpinScore(count: number, halfSpins: number): 'spin' | 'bonus' | null {
  const bonusFrom = halfSpins + BONUS_AFTER;
  if (count > bonusFrom && (count - bonusFrom) % 2 === 0) return 'bonus';
  return count >= 2 && count % 2 === 0 ? 'spin' : null;
}

/**
 * The window (ms) of stable's RPM display, as it fits a recording of stable: over a 2-second
 * spinner, a window of 300 ms keeps the display within 15 RPM (root mean square) of the game's
 * own, where lazer's 595 ms is 45 off and the number it shows lags the game's as the spinner
 * starts and stops.
 */
export const STABLE_RPM_WINDOW = 300;
