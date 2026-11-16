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

import { hasMod } from '@ord/core';
import type { RuleSet } from '@ord/core';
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

/**
 * lazer's Classic mod fades a circle or slider head that has not been hit out between its Ok and
 * Meh windows (`OsuModClassic.applyEarlyFading`), so it is gone before it is missed. Absolute
 * beatmap ms.
 */
export interface EarlyFade {
  /** When the fade starts: the object's time plus the Ok window. */
  start: number;
  /** How long it takes: the Meh window less the Ok window. */
  duration: number;
}

/**
 * Whether a play has the early fade: lazer's Classic mod does it, unless Hidden does its own
 * fading (`OsuModClassic`'s `usingHiddenFading`).
 */
export function fadesEarly(rules: Pick<RuleSet, 'client' | 'mods'>): boolean {
  return rules.client === 'lazer' && hasMod(rules.mods, 'CL') && !hasMod(rules.mods, 'HD');
}

/**
 * Sets `out` to the early fade of an object due at `time`, for a play whose Ok and Meh windows are
 * `windows`; null for a play without it.
 */
export function earlyFadeOf(
  out: EarlyFade,
  windows: Readonly<{ ok: number; meh: number }> | null,
  time: number,
): EarlyFade | null {
  if (windows === null) return null;
  out.start = time + windows.ok;
  out.duration = windows.meh - windows.ok;
  return out;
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
 * @param earlyFade Classic's fade of a piece not hit, null without it. A missed piece then
 *   has no fade of its own after the miss: it is gone by then.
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
  earlyFade: Readonly<EarlyFade> | null,
): CirclePieceState {
  const alphaAt = (t: number): number =>
    appearAlpha(t, appearTime, preempt, fadeIn, hidden) *
    (earlyFade === null ? 1 : 1 - progress(t, earlyFade.start, earlyFade.duration));
  if (judgement === null || time < judgedTime) {
    const alpha = alphaAt(time);
    out.alpha = alpha;
    out.scale = 1;
    out.numberAlpha = alpha;
    out.numberScale = 1;
    return out;
  }

  const base = alphaAt(judgedTime);
  const elapsed = time - judgedTime;
  if (judgement === false) {
    const alpha =
      earlyFade === null ? base * (1 - progress(elapsed, 0, MISS_FADE_OUT)) : alphaAt(time);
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
