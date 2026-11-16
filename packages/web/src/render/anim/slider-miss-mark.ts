/**
 * Animations of the marks osu!lazer shows where a slider's tail or a tick,
 * repeat or head was missed.
 *
 * Pure functions of time: no display objects, no allocation. The timings
 * follow osu!lazer's `LegacyJudgementPieceOld` (missed ticks) and
 * `DefaultJudgementPieceSliderTickMiss` (Copyright (c) ppy Pty Ltd, MIT
 * Licence; see THIRD_PARTY_NOTICES.md).
 */

import type { HitResult } from '@ord/core';
import { easeInQuad, easeOutQuad, progress } from './easing.ts';
import { JUDGEMENT_DURATION, createJudgementState, judgement } from './judgement.ts';
import type { JudgementState } from './judgement.ts';

/**
 * What a miss mark stands for: a missed slider tail (`ignoreMiss`, grey) or
 * a missed tick, repeat or head (`largeTickMiss`, red).
 */
export type MissMarkKind = 'ignoreMiss' | 'largeTickMiss';

/** The mark a slider point's result is shown with, or null when it shows none. */
export function missMarkKind(result: HitResult): MissMarkKind | null {
  return result === 'ignoreMiss' || result === 'largeTickMiss' ? result : null;
}

/** Colour of a mark (`OsuColour.ForHitResult`): grey for a tail, red for a tick. */
export const MISS_MARK_COLOUR: Readonly<Record<MissMarkKind, number>> = {
  ignoreMiss: 0x808080,
  largeTickMiss: 0xed1121,
};

export interface MissMarkState {
  alpha: number;
  scale: number;
}

export function createMissMarkState(): MissMarkState {
  return { alpha: 0, scale: 1 };
}

const LEGACY_FADE_IN = 120;
const LEGACY_FADE_OUT_DELAY = 250;
const LEGACY_FADE_OUT = 600;
const LEGACY_SCALE_TIME = 100;
/** How long a legacy mark is on screen at most. */
export const LEGACY_MISS_MARK_DURATION = LEGACY_FADE_OUT_DELAY + LEGACY_FADE_OUT;

const judgementScratch: JudgementState = createJudgementState();

/**
 * A skin's `sliderendmiss` / `slidertickmiss` image `elapsed` ms after the
 * miss. A still image fades in over 120 ms, shrinks from 1.2 to 1 in 100 ms
 * and fades out from 250 ms over 600 ms, unlike a missed circle's sprite. An
 * animated one has no transforms of its own and fades like a hit's sprite.
 */
export function legacyMissMark(
  out: MissMarkState,
  elapsed: number,
  animated: boolean,
): MissMarkState {
  if (animated) {
    judgement(judgementScratch, elapsed, false, true, false, 0);
    out.alpha = judgementScratch.alpha;
    out.scale = 1;
    return out;
  }
  out.alpha = 0;
  out.scale = 1;
  if (elapsed < 0 || elapsed >= LEGACY_MISS_MARK_DURATION) return out;
  out.alpha =
    Math.min(1, elapsed / LEGACY_FADE_IN) *
    (1 - progress(elapsed, LEGACY_FADE_OUT_DELAY, LEGACY_FADE_OUT));
  out.scale = 1.2 - 0.2 * easeInQuad(progress(elapsed, 0, LEGACY_SCALE_TIME));
  return out;
}

/** Diameter of the default mark in osu! pixels, the size of a slider tick. */
export const DEFAULT_MISS_MARK_SIZE = 16;
const DEFAULT_SCALE_TIME = 150;
const DEFAULT_FADE_OUT = 600;
/** How long a default mark is on screen. */
export const DEFAULT_MISS_MARK_DURATION = DEFAULT_FADE_OUT;

/**
 * The mark osu!lazer draws when no skin has an image for it: a circle the
 * size of a tick that shrinks from 1.4 to 1 in 150 ms (ease out) and fades
 * out over 600 ms.
 */
export function defaultMissMark(out: MissMarkState, elapsed: number): MissMarkState {
  out.alpha = 0;
  out.scale = 1;
  if (elapsed < 0 || elapsed >= DEFAULT_MISS_MARK_DURATION) return out;
  out.alpha = 1 - progress(elapsed, 0, DEFAULT_FADE_OUT);
  out.scale = 1.4 - 0.4 * easeOutQuad(progress(elapsed, 0, DEFAULT_SCALE_TIME));
  return out;
}

/** The longest any mark is shown, whatever its look (a lifetime bound). */
export const MISS_MARK_MAX_DURATION = Math.max(
  JUDGEMENT_DURATION,
  LEGACY_MISS_MARK_DURATION,
  DEFAULT_MISS_MARK_DURATION,
);
