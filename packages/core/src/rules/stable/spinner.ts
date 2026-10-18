/**
 * Stable's spinner rules. The required rotations and the result thresholds follow
 * osu!lazer's proportional model (`Spinner.ApplyDefaultsToSelf` and
 * `DrawableSpinner.CheckForResult`, Copyright (c) ppy Pty Ltd, MIT Licence)
 * and are a known approximation of osu! stable.
 */

import type { BaseResult } from '../results.ts';

/**
 * How much a spinner asks for and what it gives: the rotations per second
 * from OD, the result thresholds and from which rotation on spins earn bonus
 * points.
 */
export interface SpinnerRequirement {
  /** Full rotations needed for a 300. */
  readonly requiredSpins: number;
  /** Result of a spinner that ends with `progress` of the required rotations (may exceed 1). */
  result(progress: number): BaseResult;
  /** Whether the `spins`-th full rotation (1-based) is a bonus rotation. */
  isBonusSpin(spins: number): boolean;
}

/**
 * Required full rotations per second at OD 0, 5 and 10; linear in between.
 * These are lazer's 90 / 150 / 225 rotations per minute.
 */
export const SPINNER_RATE_OD0 = 1.5;
export const SPINNER_RATE_OD5 = 2.5;
export const SPINNER_RATE_OD10 = 3.75;

/** A spinner earns a 100 above this fraction of the required rotations. */
export const SPINNER_100_PROGRESS = 0.9;
/** A spinner earns a 50 above this fraction of the required rotations. */
export const SPINNER_50_PROGRESS = 0.75;

/** Points for every completed rotation. */
export const SPINNER_SPIN_SCORE = 100;
/** Additional points for every rotation completed beyond the required ones. */
export const SPINNER_BONUS_SCORE = 1000;

/** Rotations per second a spinner asks for at the given OD. */
export function spinnerRotationsPerSecond(overallDifficulty: number): number {
  if (overallDifficulty > 5) {
    return (
      SPINNER_RATE_OD5 + ((SPINNER_RATE_OD10 - SPINNER_RATE_OD5) * (overallDifficulty - 5)) / 5
    );
  }
  return SPINNER_RATE_OD0 + ((SPINNER_RATE_OD5 - SPINNER_RATE_OD0) * overallDifficulty) / 5;
}

/** Full rotations needed for a 300 on a spinner of `duration` milliseconds. */
export function spinnerRequiredSpins(duration: number, overallDifficulty: number): number {
  return Math.max(0, Math.floor((duration / 1000) * spinnerRotationsPerSecond(overallDifficulty)));
}

/** Result of a spinner that ends with the given progress. */
export function spinnerResult(progress: number): BaseResult {
  if (progress >= 1) return 300;
  if (progress > SPINNER_100_PROGRESS) return 100;
  if (progress > SPINNER_50_PROGRESS) return 50;
  return 0;
}

/**
 * A spinner of `duration` milliseconds at the given OD: every rotation
 * beyond the required ones is a bonus rotation.
 */
export function spinnerRequirement(
  duration: number,
  overallDifficulty: number,
): SpinnerRequirement {
  const requiredSpins = spinnerRequiredSpins(duration, overallDifficulty);
  return {
    requiredSpins,
    result: spinnerResult,
    isBonusSpin: (spins) => spins > requiredSpins,
  };
}
