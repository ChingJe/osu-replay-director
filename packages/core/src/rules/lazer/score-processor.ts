/**
 * Lazer's standardised scoring: score, combo, statistics, accuracy and
 * grade of a play.
 *
 * Ported from osu!lazer's `ScoreProcessor`, `JudgementProcessor`
 * (`SimulateAutoplay`) and `OsuScoreProcessor` (Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>, MIT Licence).
 */

import { roundHalfToEven } from '../../math.ts';
import type { HitObject, ProcessedBeatmap, Slider, Spinner } from '../../objects/types.ts';
import { affectsCombo, isHit } from '../results.ts';
import type { HitResult, HitStatistics } from '../results.ts';
import type { Grade, Judgement, ScoreChange, ScoreProcessor } from '../types.ts';
import {
  affectsAccuracy,
  baseScore,
  isBonus,
  isScorable,
  lazerJudgement,
  maxResultOf,
} from './judgements.ts';
import type { LazerJudged, LazerSliderStyle } from './judgements.ts';
import type { LazerSpinnerRequirement } from './spinner.ts';

/** Standardised score of a play that hits everything, before mod multipliers. */
const MAX_SCORE = 1_000_000;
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

export interface LazerScoreOptions extends PerfectPlayOptions {
  /** Hidden or Flashlight: the silver grades. */
  readonly silver: boolean;
  /** The product of the mods' score multipliers. */
  readonly multiplier: number;
}

/**
 * Lazer's standardised score:
 * `500,000 × accuracy × comboProgress + 500,000 × accuracy^5 ×
 * accuracyProgress + bonus`, rounded, times the mod multiplier, rounded.
 *
 * - Accuracy is the base score of the results so far over the best they
 *   could have been (300 for a circle, 30 for a tick, 150 for a tail...).
 * - `comboProgress` sums, for every scored result, its object's best base
 *   score times the square root of the combo after it, over the same sum
 *   for a play that hits everything (in lazer's object order).
 * - `accuracyProgress` is the share of accuracy results judged so far.
 * - The bonus is 10 per small and 50 per large spinner bonus.
 *
 * A spinner's bonus rotations that were not spun count as `ignoreMiss` in
 * the statistics when it ends, as lazer judges their ticks then.
 */
export class LazerScoreProcessor implements ScoreProcessor {
  private readonly options: LazerScoreOptions;
  private readonly maximum: Tally;
  private readonly current = new Tally();
  private readonly counted: HitStatistics = {};
  /** Spinner index to the bonus ticks it gave. */
  private readonly spinnerTicks = new Map<number, number>();
  private totalScore = 0;

  constructor(beatmap: ProcessedBeatmap, options: LazerScoreOptions) {
    this.options = options;
    this.maximum = perfectPlay(beatmap, options);
  }

  get score(): number {
    return this.totalScore;
  }

  get combo(): number {
    return this.current.combo;
  }

  get maxCombo(): number {
    return this.current.highestCombo;
  }

  get statistics(): Readonly<HitStatistics> {
    return this.counted;
  }

  get accuracy(): number {
    return this.current.accuracy;
  }

  get grade(): Grade {
    const accuracy = this.current.accuracy;
    const silver = this.options.silver;
    const missed = (this.counted[0] ?? 0) > 0;
    if (accuracy === 1 && !missed) return silver ? 'SSH' : 'SS';
    if (accuracy >= 0.95 && !missed) return silver ? 'SH' : 'S';
    if (accuracy >= 0.9) return 'A';
    if (accuracy >= 0.8) return 'B';
    if (accuracy >= 0.7) return 'C';
    return 'D';
  }

  apply(judgement: Judgement): ScoreChange {
    const { result, maxResult } = lazerJudgement(judgement, this.options.sliders);
    const comboBefore = this.current.combo;
    const scoreBefore = this.totalScore;
    this.count(result);
    this.current.add(result, maxResult);
    if (judgement.type === 'spinnerSpin') {
      const index = judgement.spinner.index;
      this.spinnerTicks.set(index, (this.spinnerTicks.get(index) ?? 0) + 1);
    } else if (judgement.type === 'object' && judgement.object.kind === 'spinner') {
      this.missUnspunTicks(judgement.object);
    }
    this.totalScore = this.computeScore();
    const broke = affectsCombo(result) && !isHit(result);
    return { scoreGained: this.totalScore - scoreBefore, comboLost: broke ? comboBefore : 0 };
  }

  private count(result: HitResult): void {
    this.counted[result] = (this.counted[result] ?? 0) + 1;
  }

  /** Lazer misses the ticks of the rotations not spun before the spinner's result. */
  private missUnspunTicks(spinner: Spinner): void {
    const requirement = this.options.spinnerRequirement(spinner);
    const ticks = requirement.smallBonusSpins + requirement.largeBonusSpins;
    const given = this.spinnerTicks.get(spinner.index) ?? 0;
    for (let i = given; i < ticks; i++) this.count('ignoreMiss');
  }

  private computeScore(): number {
    const { current, maximum } = this;
    const accuracy = current.accuracy;
    const comboProgress =
      maximum.comboPortion > 0 ? current.comboPortion / maximum.comboPortion : 1;
    const accuracyProgress =
      maximum.accuracyJudgements > 0 ? current.accuracyJudgements / maximum.accuracyJudgements : 1;
    const withoutMods = roundHalfToEven(
      (MAX_SCORE / 2) * accuracy * comboProgress +
        (MAX_SCORE / 2) * accuracy ** 5 * accuracyProgress +
        current.bonusPortion,
    );
    return roundHalfToEven(withoutMods * this.options.multiplier);
  }
}
