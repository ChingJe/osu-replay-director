/**
 * Lazer's standardised scoring: score, combo, statistics, accuracy and
 * grade of a play.
 *
 * Ported from osu!lazer's `ScoreProcessor` and `OsuScoreProcessor`
 * (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT Licence); the sums and
 * the play that hits everything are in `tally.ts`.
 */

import { roundHalfToEven } from '../../math.ts';
import type { ProcessedBeatmap, Spinner } from '../../objects/types.ts';
import { affectsCombo, isHit } from '../results.ts';
import type { HitResult, HitStatistics } from '../results.ts';
import type { Grade, Judgement, ScoreChange, ScoreProcessor } from '../types.ts';
import { lazerJudgement } from './judgements.ts';
import { Tally, perfectPlay } from './tally.ts';
import type { PerfectPlayOptions } from './tally.ts';

/** Standardised score of a play that hits everything, before mod multipliers. */
const MAX_SCORE = 1_000_000;
export interface LazerScoreOptions extends PerfectPlayOptions {
  /** Hidden or Flashlight: the silver grades. */
  readonly silver: boolean;
  /** The product of the mods' score multipliers. */
  readonly multiplier: number;
  /**
   * Round the score once, after the multiplier, instead of also before it
   * (releases before 2024.519.0; see `RELEASE_2024_519`).
   */
  readonly roundOnce: boolean;
}

/**
 * Lazer's standardised score:
 * `500,000 × accuracy × comboProgress + 500,000 × accuracy^5 ×
 * accuracyProgress + bonus`, rounded, times the mod multiplier, rounded
 * (with `roundOnce`, rounded only after the multiplier).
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
    const raw =
      (MAX_SCORE / 2) * accuracy * comboProgress +
      (MAX_SCORE / 2) * accuracy ** 5 * accuracyProgress +
      current.bonusPortion;
    const { multiplier, roundOnce } = this.options;
    if (roundOnce) return roundHalfToEven(raw * multiplier);
    return roundHalfToEven(roundHalfToEven(raw) * multiplier);
  }
}
