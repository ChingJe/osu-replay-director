/**
 * Animations of the judgement sprites (300, 100, 50, miss).
 *
 * Pure functions of time and play state: no display objects, no allocation.
 * Functions that produce several values write into an `out` object supplied
 * by the caller.
 *
 * The timings follow osu!stable as reproduced by osu!lazer's legacy judgement pieces
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import type { BaseResult, HitResult } from '@ord/core';
import { easeInQuad, progress } from './easing.ts';

/**
 * The judgement whose sprite shows for an object's result: none while it is
 * unjudged, none for a result without a sprite (only 300, 100, 50 and miss
 * have one), and none for a 300 when 300s are hidden.
 */
export function shownJudgement(result: HitResult | null, hideHit300: boolean): BaseResult | null {
  if (typeof result !== 'number') return null;
  return result === 300 && hideHit300 ? null : result;
}

const JUDGEMENT_FADE_IN = 120;
const JUDGEMENT_FADE_OUT_DELAY = 500;
const JUDGEMENT_FADE_OUT = 600;
/** Total time a judgement sprite is on screen. */
export const JUDGEMENT_DURATION = JUDGEMENT_FADE_OUT_DELAY + JUDGEMENT_FADE_OUT;
/** Largest tilt of a miss sprite, in radians (8.6 degrees). */
export const MISS_MAX_ROTATION = (8.6 * Math.PI) / 180;

export interface JudgementState {
  alpha: number;
  scale: number;
  /** Radians. */
  rotation: number;
  /** Vertical offset in skin pixels of the sprite, before the object scale. */
  offsetY: number;
}

export function createJudgementState(): JudgementState {
  return { alpha: 0, scale: 1, rotation: 0, offsetY: 0 };
}

/** Deterministic pseudo-random number in [-1, 1) from an integer seed. */
export function seededUnit(seed: number): number {
  let h = (seed | 0) + 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x80000000 - 1;
}

/**
 * Animation of a judgement sprite `elapsed` ms after the judgement.
 *
 * - All: fade in 120 ms, hold, fade out from 500 ms over 600 ms.
 * - Miss: shrinks from 1.6 to 1 in 100 ms, tilts by a random angle (derived
 *   from `seed`, so the same object always tilts the same way) and, for skin
 *   versions >= 2.0, drops down.
 * - Hits with a single-frame sprite: quick bounce 0.6 -> 1.1 -> 0.9 -> 1.
 *   Animated sprites do not scale.
 */
export function judgement(
  out: JudgementState,
  elapsed: number,
  miss: boolean,
  animated: boolean,
  modernSkin: boolean,
  seed: number,
): JudgementState {
  out.alpha = 0;
  out.scale = 1;
  out.rotation = 0;
  out.offsetY = 0;
  if (elapsed < 0 || elapsed >= JUDGEMENT_DURATION) return out;

  out.alpha =
    Math.min(1, elapsed / JUDGEMENT_FADE_IN) *
    (1 - progress(elapsed, JUDGEMENT_FADE_OUT_DELAY, JUDGEMENT_FADE_OUT));

  if (miss) {
    out.scale = 1.6 - 0.6 * easeInQuad(progress(elapsed, 0, 100));
    const rotation = MISS_MAX_ROTATION * seededUnit(seed);
    out.rotation =
      elapsed < JUDGEMENT_FADE_IN
        ? rotation * (elapsed / JUDGEMENT_FADE_IN)
        : rotation *
          (1 +
            easeInQuad(
              progress(elapsed, JUDGEMENT_FADE_IN, JUDGEMENT_DURATION - JUDGEMENT_FADE_IN),
            ));
    if (modernSkin) out.offsetY = -5 + 80 * easeInQuad(elapsed / JUDGEMENT_DURATION);
    return out;
  }

  if (!animated) {
    const t = elapsed / JUDGEMENT_FADE_IN;
    if (t < 0.8) out.scale = 0.6 + 0.5 * (t / 0.8);
    else if (t < 1) out.scale = 1.1;
    else if (t < 1.2) out.scale = 1.1 - 0.2 * ((t - 1) / 0.2);
    else if (t < 1.4) out.scale = 0.95 + 0.05 * ((t - 1.2) / 0.2);
  }
  return out;
}
