/**
 * Animations of hit circles (and of the circles of slider heads and ends):
 * fading in, the approach circle, the hit and miss animations and the shake.
 *
 * Pure functions of time and play state: no display objects, no allocation.
 * Functions that produce several values write into an `out` object supplied
 * by the caller.
 *
 * The timings follow osu!stable as reproduced by osu!lazer's legacy hit circles
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import type { PointJudgement } from '../types.ts';
import { clamp01, easeOutQuad, progress } from './easing.ts';

// ---- Appearing ---------------------------------------------------------

/** Hidden: fraction of the preempt spent fading in, then fading out. */
export const HIDDEN_FADE_IN = 0.4;
const HIDDEN_FADE_OUT = 0.3;

/**
 * Alpha of an object that starts to appear at `appearTime` and is due
 * `preempt` ms later, before any hit/miss animation.
 *
 * Normal: fades in over `fadeIn` and stays. Hidden: fades in over
 * `0.4 * preempt`, then out over `0.3 * preempt`.
 */
export function appearAlpha(
  time: number,
  appearTime: number,
  preempt: number,
  fadeIn: number,
  hidden: boolean,
): number {
  if (time < appearTime) return 0;
  if (!hidden) return progress(time, appearTime, fadeIn);
  const fadeInEnd = appearTime + preempt * HIDDEN_FADE_IN;
  if (time < fadeInEnd) return progress(time, appearTime, preempt * HIDDEN_FADE_IN);
  return 1 - progress(time, fadeInEnd, preempt * HIDDEN_FADE_OUT);
}

/** Approach circles start at this multiple of the circle size. */
const APPROACH_START_SCALE = 4;

/** Scale of the approach circle relative to the hit circle: 4 at `hitTime - preempt`, 1 at `hitTime`. */
export function approachCircleScale(time: number, hitTime: number, preempt: number): number {
  return 1 + (APPROACH_START_SCALE - 1) * clamp01((hitTime - time) / preempt);
}

/** Alpha of the approach circle of an unjudged object; it is gone once the hit time is reached. */
export function approachCircleAlpha(
  time: number,
  hitTime: number,
  preempt: number,
  fadeIn: number,
): number {
  if (time >= hitTime) return 0;
  return progress(time, hitTime - preempt, Math.min(fadeIn * 2, preempt));
}

// ---- Hit circles -------------------------------------------------------

/** A hit circle grows to this scale and fades out over this many ms when hit. */
export const HIT_SCALE = 1.4;
export const HIT_FADE_OUT = 240;
/** A missed circle fades out over this many ms without growing. */
export const MISS_FADE_OUT = 100;
/** Skins of version 2.0 and later fade the number this fast on a hit, without scaling it. */
const NUMBER_FADE_OUT = HIT_FADE_OUT / 4;

export interface CirclePieceState {
  /** Alpha of circle and overlay. */
  alpha: number;
  /** Scale of circle and overlay, 1 = normal size. */
  scale: number;
  numberAlpha: number;
  numberScale: number;
}

export function createCirclePieceState(): CirclePieceState {
  return { alpha: 0, scale: 1, numberAlpha: 0, numberScale: 1 };
}

/**
 * State of a circle (or slider head / end circle) at `time`.
 *
 * @param judgement What happened to the piece, and `judgedTime` when. A
 *   judgement later than `time` is ignored.
 * @param modernNumber True for skin versions >= 2.0 (number fades fast, no scaling).
 */
export function circlePiece(
  out: CirclePieceState,
  time: number,
  appearTime: number,
  preempt: number,
  fadeIn: number,
  hidden: boolean,
  judgement: PointJudgement,
  judgedTime: number,
  modernNumber: boolean,
): CirclePieceState {
  if (judgement === null || time < judgedTime) {
    const alpha = appearAlpha(time, appearTime, preempt, fadeIn, hidden);
    out.alpha = alpha;
    out.scale = 1;
    out.numberAlpha = alpha;
    out.numberScale = 1;
    return out;
  }

  const base = appearAlpha(judgedTime, appearTime, preempt, fadeIn, hidden);
  const elapsed = time - judgedTime;
  if (judgement === false) {
    const alpha = base * (1 - progress(elapsed, 0, MISS_FADE_OUT));
    out.alpha = alpha;
    out.scale = 1;
    out.numberAlpha = alpha;
    out.numberScale = 1;
    return out;
  }

  const p = progress(elapsed, 0, HIT_FADE_OUT);
  out.alpha = base * (1 - p);
  out.scale = 1 + (HIT_SCALE - 1) * easeOutQuad(p);
  if (modernNumber) {
    out.numberAlpha = base * (1 - progress(elapsed, 0, NUMBER_FADE_OUT));
    out.numberScale = 1;
  } else {
    out.numberAlpha = out.alpha;
    out.numberScale = out.scale;
  }
  return out;
}

// ---- Shake -------------------------------------------------------------

export const SHAKE_DURATION = 160;
export const SHAKE_AMOUNT = 8;

/** Horizontal offset in osu! pixels `elapsed` ms after a shake started: two quick swings. */
export function shakeOffset(elapsed: number): number {
  if (!(elapsed > 0) || elapsed >= SHAKE_DURATION) return 0;
  return SHAKE_AMOUNT * Math.sin((elapsed / SHAKE_DURATION) * 4 * Math.PI);
}
