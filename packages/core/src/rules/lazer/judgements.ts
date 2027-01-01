/**
 * What lazer makes of a judgement: which of its objects was judged and the
 * best result that object could have had, which scoring and health need.
 *
 * Follows osu!lazer's `HitResult`, `Judgement`, `ScoreProcessor` and the
 * osu! judgements (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT Licence).
 */

import type { HitObject } from '../../objects/types.ts';
import type { HitResult } from '../results.ts';
import type { Judgement } from '../types.ts';

/** Lazer's objects that are judged: top-level ones and their nested ones. */
export type LazerJudged =
  | 'circle'
  | 'slider'
  | 'spinner'
  | 'head'
  | 'tick'
  | 'repeat'
  | 'tail'
  | 'spinnerTick'
  | 'spinnerBonusTick';

/** A judgement as lazer sees it. */
export interface LazerJudgement {
  readonly judged: LazerJudged;
  readonly result: HitResult;
  /** The best result the judged object can have. */
  readonly maxResult: HitResult;
  /** The top-level object it belongs to. */
  readonly object: HitObject;
}

/**
 * How lazer judges sliders under the mods played:
 *
 * - `default`: the head like a circle, the tail `sliderTailHit` or
 *   `ignoreMiss`, the slider itself ignored;
 * - `classic`: the Classic mod's `no_slider_head_accuracy`, the head and
 *   tail ticks and the slider judged like a circle;
 * - `strict`: Strict Tracking, where a missed tail is a `largeTickMiss`;
 * - `strictCircleTail`: Strict Tracking before release 2025.710.0, which
 *   judged the tail like a circle, 300 or miss (ppy/osu pull request 33752).
 */
export type LazerSliderStyle = 'default' | 'classic' | 'strict' | 'strictCircleTail';

/** The best result of each judged object, with sliders judged in `style`. */
export function maxResultOf(judged: LazerJudged, style: LazerSliderStyle): HitResult {
  const classic = style === 'classic';
  switch (judged) {
    case 'circle':
    case 'spinner':
      return 300;
    case 'slider':
      return classic ? 300 : 'ignoreHit';
    case 'head':
      return classic ? 'largeTickHit' : 300;
    case 'tick':
    case 'repeat':
      return 'largeTickHit';
    case 'tail':
      if (classic) return 'smallTickHit';
      return style === 'strictCircleTail' ? 300 : 'sliderTailHit';
    case 'spinnerTick':
      return 'smallBonus';
    case 'spinnerBonusTick':
      return 'largeBonus';
  }
}

/** A tail judged by stable's rules as Classic judges it: a small tick. */
export function classicTail(hit: boolean): HitResult {
  return hit ? 'smallTickHit' : 'smallTickMiss';
}

/** `judgement` as lazer sees it. */
export function lazerJudgement(judgement: Judgement, style: LazerSliderStyle): LazerJudgement {
  let judged: LazerJudged;
  let object: HitObject;
  switch (judgement.type) {
    case 'object':
      judged = judgement.object.kind;
      object = judgement.object;
      break;
    case 'sliderPoint':
      judged = judgement.point.kind;
      object = judgement.slider;
      break;
    case 'spinnerSpin':
      judged = judgement.bonus ? 'spinnerBonusTick' : 'spinnerTick';
      object = judgement.spinner;
      break;
  }
  return { judged, result: judgement.result, maxResult: maxResultOf(judged, style), object };
}

/** Whether lazer scores `result` at all (`IsScorable`): everything but the ignored results. */
export function isScorable(result: HitResult): boolean {
  return result !== 'ignoreHit' && result !== 'ignoreMiss';
}

/** Whether `result` is a spinner bonus (`IsBonus`). */
export function isBonus(result: HitResult): boolean {
  return result === 'smallBonus' || result === 'largeBonus';
}

/** Whether `result` counts towards accuracy (`AffectsAccuracy`). */
export function affectsAccuracy(result: HitResult): boolean {
  return isScorable(result) && !isBonus(result);
}

/** Lazer's base score of a result (`ScoreProcessor.GetBaseScoreForResult`). */
export function baseScore(result: HitResult): number {
  switch (result) {
    case 300:
      return 300;
    case 100:
      return 100;
    case 50:
      return 50;
    case 'smallTickHit':
      return 10;
    case 'largeTickHit':
      return 30;
    case 'sliderTailHit':
      return 150;
    case 'smallBonus':
      return 10;
    case 'largeBonus':
      return 50;
    default:
      return 0;
  }
}
