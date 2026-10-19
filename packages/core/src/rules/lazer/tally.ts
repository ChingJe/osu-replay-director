/**
 * The running sums of lazer's standardised scoring, and those of a play
 * that hits everything (the maxima), which scoring and Accuracy Challenge
 * share.
 *
 * Ported from osu!lazer's `ScoreProcessor` and `JudgementProcessor`
 * (`SimulateAutoplay`) (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT
 * Licence).
 */

import type { HitObject, ProcessedBeatmap, Slider, Spinner } from '../../objects/types.ts';
import { affectsCombo, isHit } from '../results.ts';
import type { HitResult } from '../results.ts';
import { affectsAccuracy, baseScore, isBonus, isScorable, maxResultOf } from './judgements.ts';
import type { LazerJudged, LazerSliderStyle } from './judgements.ts';
import type { LazerSpinnerRequirement } from './spinner.ts';

const COMBO_EXPONENT = 0.5;

/**
 * The running sums standardised scoring is computed from. A play keeps one,
 * and so does the simulated play that hits everything (the maxima).
 */
export class Tally {
  combo = 0;
  highestCombo = 0;
  /** Base score of the results that count towards accuracy. */
  baseScore = 0;
  /** Base score those results could have had at best. */
  maximumBaseScore = 0;
  accuracyJudgements = 0;
  comboPortion = 0;
  bonusPortion = 0;

  /** Adds a `result` of an object whose best result is `maxResult`. */
  add(result: HitResult, maxResult: HitResult): void {
    if (affectsCombo(result)) {
      if (isHit(result)) this.combo++;
      else this.combo = 0;
    }
    this.highestCombo = Math.max(this.highestCombo, this.combo);
    if (affectsAccuracy(maxResult)) {
      this.maximumBaseScore += baseScore(maxResult);
      this.accuracyJudgements++;
    }
    if (affectsAccuracy(result)) this.baseScore += baseScore(result);
    if (isBonus(result)) this.bonusPortion += baseScore(result);
    else if (isScorable(result)) {
      this.comboPortion += baseScore(maxResult) * this.combo ** COMBO_EXPONENT;
    }
  }

  get accuracy(): number {
    return this.maximumBaseScore > 0 ? this.baseScore / this.maximumBaseScore : 1;
  }

  /**
   * The best accuracy the play can still end with, against `maximum` (the
   * tally of a play that hits everything): what is left counts as perfect.
   */
  maximumAccuracy(maximum: Tally): number {
    const total = maximum.baseScore;
    if (total <= 0) return 1;
    return (this.baseScore + (total - this.maximumBaseScore)) / total;
  }
}

/** One judged object of the simulated perfect play. */
type Simulated = readonly [judged: LazerJudged, count: number];

/** Lazer's nested objects of a slider in their order: the head, ticks and repeats, the tail. */
function sliderJudgements(slider: Slider): Simulated[] {
  const nested: Simulated[] = [];
  for (const event of slider.events) if (event.kind !== 'tail') nested.push([event.kind, 1]);
  nested.push(['tail', 1], ['slider', 1]);
  return nested;
}

/** What the perfect play (and the order of its judgements) depends on. */
export interface PerfectPlayOptions {
  /** How sliders are judged. */
  readonly sliders: LazerSliderStyle;
  /** The rotations a spinner asks for and rewards. */
  spinnerRequirement(spinner: Spinner): LazerSpinnerRequirement;
}

/** Lazer's judgements of `object` in a play that hits everything, in order. */
function simulated(object: HitObject, options: PerfectPlayOptions): Simulated[] {
  switch (object.kind) {
    case 'circle':
      return [['circle', 1]];
    case 'slider':
      return sliderJudgements(object);
    case 'spinner': {
      const requirement = options.spinnerRequirement(object);
      return [
        ['spinnerTick', requirement.smallBonusSpins],
        ['spinnerBonusTick', requirement.largeBonusSpins],
        ['spinner', 1],
      ];
    }
  }
}

/** The tally of a play that hits everything, in lazer's order (`SimulateAutoplay`). */
export function perfectPlay(beatmap: ProcessedBeatmap, options: PerfectPlayOptions): Tally {
  const tally = new Tally();
  for (const object of beatmap.hitObjects) {
    for (const [judged, count] of simulated(object, options)) {
      const max = maxResultOf(judged, options.sliders);
      for (let i = 0; i < count; i++) tally.add(max, max);
    }
  }
  return tally;
}
