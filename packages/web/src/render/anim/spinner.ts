/**
 * Animations of spinners: fading in and out, the approach circle, the
 * "spin!" prompt, the "clear" text and the bonus counter.
 *
 * Pure functions of time and play state: no display objects, no allocation.
 * Functions that produce several values write into an `out` object supplied
 * by the caller.
 *
 * The timings follow osu!stable as reproduced by osu!lazer's legacy spinner
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import { easeOutQuad, progress } from './easing.ts';

/** Spinners fade in during the last 200 ms before they start and fade out after they end. */
const SPINNER_FADE_IN = 200;
const SPINNER_FADE_OUT = 240;

export function spinnerAlpha(time: number, startTime: number, endTime: number): number {
  if (time <= endTime) return progress(time, startTime - SPINNER_FADE_IN, SPINNER_FADE_IN);
  return 1 - progress(time, endTime, SPINNER_FADE_OUT);
}

/** Scale of the spinner approach circle in multiples of its sprite scale: 1.86 shrinking to 0.1. */
export function spinnerApproachScale(time: number, startTime: number, endTime: number): number {
  return 1.86 - (1.86 - 0.1) * progress(time, startTime, endTime - startTime);
}

/** Alpha of the "spin!" prompt: gone by the end of the spinner. */
export function spinnerSpinAlpha(time: number, startTime: number, endTime: number): number {
  const fade = Math.min(400, endTime - startTime);
  return 1 - progress(time, endTime - fade, fade);
}

export interface SpinnerClearState {
  alpha: number;
  scale: number;
}

/** The "clear" text: pops in at double size when the spinner is cleared. */
export function spinnerClear(
  out: SpinnerClearState,
  time: number,
  clearedAt: number | null,
): SpinnerClearState {
  out.alpha = 0;
  out.scale = 1;
  if (clearedAt === null || time < clearedAt) return out;
  const elapsed = time - clearedAt;
  out.alpha = progress(elapsed, 0, 120);
  if (elapsed < 240) out.scale = 2 - 1.2 * easeOutQuad(elapsed / 240);
  else out.scale = 0.8 + 0.2 * progress(elapsed, 240, 160);
  return out;
}

export interface SpinnerBonusLook {
  alpha: number;
  /** In multiples of the skin sprite scale, or (with `absolute`) in virtual pixels per skin pixel. */
  scale: number;
  /** True when `scale` is not relative to the sprite scale (lazer's max animation). */
  absolute: boolean;
}

/**
 * The bonus counter after a bonus rotation at `bonusAt`, as in lazer's
 * `LegacySpinner`: the number pops in and fades out; the last possible
 * bonus grows larger and fades faster. Its scale is relative to the
 * sprite scale, except for the last bonus, whose 1.4 and 1.8 lazer
 * applies as they are.
 */
export function spinnerBonusLook(
  out: SpinnerBonusLook,
  time: number,
  bonusAt: number | null,
  max: boolean,
): SpinnerBonusLook {
  out.alpha = 0;
  out.scale = 1;
  out.absolute = false;
  if (bonusAt === null || time < bonusAt) return out;
  const elapsed = time - bonusAt;
  if (max) {
    out.alpha = 1 - easeOutQuad(progress(elapsed, 0, 500));
    out.scale = 1.4 + (1.8 - 1.4) * easeOutQuad(progress(elapsed, 0, 1000));
    out.absolute = true;
  } else {
    out.alpha = 1 - easeOutQuad(progress(elapsed, 0, 800));
    out.scale = 2 + (1.28 - 2) * easeOutQuad(progress(elapsed, 0, 800));
  }
  return out;
}
