/**
 * Stable's health, as a simplified model. Health runs from 0 to 1 and starts at 1.
 *
 * Every constant of the model is in `HEALTH_CONSTANTS`; they are initial
 * values meant to be tuned by feel.
 */

import type { BaseResult } from '../results.ts';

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
export function healthChangeForResult(result: BaseResult, hpDrainRate: number): number {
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
