/**
 * Animations of spinners: fading in and out, the approach circle, the
 * "spin!" prompt and the "clear" text.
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
