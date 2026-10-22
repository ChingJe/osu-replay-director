/** Stable's ScoreV1 score, combo and hit counts of a play. */

import type { ProcessedBeatmap } from '../../objects/types.ts';
import { hasSilverGrades } from '../../mods.ts';
import type { AppliedMod } from '../../mods.ts';
import { affectsCombo, hitCounts, isHit, isIgnored } from '../results.ts';
import type { HitResult, HitStatistics } from '../results.ts';
import type { Grade, Judgement, ScoreChange, ScoreProcessor } from '../types.ts';
import {
  SLIDER_EDGE_SCORE,
  SLIDER_TICK_SCORE,
  accuracy,
  computeGrade,
  difficultyMultiplier,
  hitScore,
  modScoreMultiplier,
  scoringDrainSeconds,
} from './scoring.ts';
import { SPINNER_BONUS_SCORE, SPINNER_SPIN_SCORE } from './spinner.ts';

/**
 * - A circle, slider or spinner result scores `hitScore` with the combo
 *   before it; circles and spinners add one combo when hit (a slider's
 *   scoring points already did), and a miss breaks the combo.
 * - A hit slider head, repeat or tail scores 30 and a tick 10, each adding
 *   one combo; a missed one breaks the combo.
 * - A spinner's half rotations score 100 (`smallBonus`), 1100 for a bonus
 *   (`largeBonus`), or nothing (`ignoreHit`, see `halfSpinScore`), and leave
 *   the combo alone.
 * - Results that do not affect the combo (`affectsCombo`: small ticks,
 *   ignored results) neither add to it nor break it, whatever they belong
 *   to; ignored results (`isIgnored`, such as stable's missed tail) are
 *   also worth nothing.
 *
 * Every judgement is counted in `statistics` under its result.
 */
export class StableScoreProcessor implements ScoreProcessor {
  /** ScoreV1 difficulty multiplier of the beatmap. */
  readonly difficultyMultiplier: number;
  /** Product of the score multipliers of the mods. */
  readonly modMultiplier: number;

  /** Hidden or Flashlight: the silver grades. */
  private readonly silver: boolean;
  private totalScore = 0;
  private currentCombo = 0;
  private highestCombo = 0;
  private readonly counted: HitStatistics = {};

  constructor(beatmap: ProcessedBeatmap, mods: readonly AppliedMod[]) {
    // Stable computes the multiplier from the file's settings, before HR or EZ.
    const difficulty = beatmap.baseDifficulty;
    this.difficultyMultiplier = difficultyMultiplier({
      hpDrainRate: difficulty.hpDrainRate,
      circleSize: difficulty.circleSize,
      overallDifficulty: difficulty.overallDifficulty,
      objectCount: beatmap.hitObjects.length,
      drainSeconds: scoringDrainSeconds(beatmap.hitObjects, beatmap.breaks),
    });
    this.modMultiplier = modScoreMultiplier(mods);
    this.silver = hasSilverGrades(mods);
  }

  get score(): number {
    return this.totalScore;
  }

  get combo(): number {
    return this.currentCombo;
  }

  get maxCombo(): number {
    return this.highestCombo;
  }

  get statistics(): Readonly<HitStatistics> {
    return this.counted;
  }

  get accuracy(): number {
    return accuracy(hitCounts(this.counted));
  }

  /** Silver SS and S with Hidden. */
  get grade(): Grade {
    return computeGrade(hitCounts(this.counted), this.silver);
  }

  apply(judgement: Judgement): ScoreChange {
    this.counted[judgement.result] = (this.counted[judgement.result] ?? 0) + 1;
    if (isIgnored(judgement.result)) return { scoreGained: 0, comboLost: 0 };
    switch (judgement.type) {
      case 'object':
        return this.applyResult(judgement.result, judgement.object.kind !== 'slider');
      case 'sliderPoint': {
        const { result } = judgement;
        if (isHit(result)) {
          const scoreGained =
            judgement.point.kind === 'tick' ? SLIDER_TICK_SCORE : SLIDER_EDGE_SCORE;
          this.totalScore += scoreGained;
          if (affectsCombo(result)) this.increaseCombo();
          return { scoreGained, comboLost: 0 };
        }
        return { scoreGained: 0, comboLost: affectsCombo(result) ? this.breakCombo() : 0 };
      }
      case 'spinnerSpin': {
        const scoreGained = SPINNER_SPIN_SCORE + (judgement.bonus ? SPINNER_BONUS_SCORE : 0);
        this.totalScore += scoreGained;
        return { scoreGained, comboLost: 0 };
      }
    }
  }

  /**
   * The result of a circle, slider or spinner. The combo counts the hits
   * before this one; a hit adds one to it unless `addsCombo` is false.
   */
  private applyResult(result: HitResult, addsCombo: boolean): ScoreChange {
    const hit = isHit(result);
    const scoreGained =
      typeof result === 'number'
        ? hitScore(result, this.currentCombo, this.difficultyMultiplier, this.modMultiplier)
        : 0;
    this.totalScore += scoreGained;
    const counts = affectsCombo(result);
    if (hit && addsCombo && counts) this.increaseCombo();
    return { scoreGained, comboLost: hit || !counts ? 0 : this.breakCombo() };
  }

  /** Resets the combo and returns the combo lost (0 when there was none). */
  private breakCombo(): number {
    const lost = this.currentCombo;
    this.currentCombo = 0;
    return lost;
  }

  private increaseCombo(): void {
    this.currentCombo++;
    if (this.currentCombo > this.highestCombo) this.highestCombo = this.currentCombo;
  }
}
