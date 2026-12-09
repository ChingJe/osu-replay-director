/**
 * The motion blur shutter as the settings and the export dialog offer it: a share of the frame
 * interval (10 % to 100 %) in steps of 10 %. The job keeps it as a fraction (0.1–1).
 */

import { MOTION_BLUR_LIMITS } from '@ord/core';

/** The step between two choices, in percent. */
export const SHUTTER_STEP_PERCENT = 10;

/** The shutter fraction as a whole percentage (0.3 is 30; no floating point tail). */
export function shutterPercent(shutter: number): number {
  return Math.round(shutter * 100);
}

/** The shutter fraction of a percentage. */
export function shutterFraction(percent: number): number {
  return percent / 100;
}

/**
 * The percentages a list of choices holds: every step from the smallest to the largest shutter,
 * and `current` as well when a saved value (or a job file) lies between two steps.
 */
export function shutterChoices(current: number): number[] {
  const { min, max } = MOTION_BLUR_LIMITS.shutter;
  const choices: number[] = [];
  for (
    let percent = shutterPercent(min);
    percent <= shutterPercent(max);
    percent += SHUTTER_STEP_PERCENT
  ) {
    choices.push(percent);
  }
  const own = shutterPercent(current);
  if (!choices.includes(own)) choices.push(own);
  return choices.sort((a, b) => a - b);
}
