/** Stable's ScoreV1 score, combo and hit counts of a play. */

import type { ProcessedBeatmap } from '../../objects/types.ts';
import { hasMod } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import { hitCounts, isHit } from '../results.ts';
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
 *   one combo; a missed one breaks the combo, unless its result says it
 *   keeps it (`ignoreMiss`, `smallTickMiss`: the tail).
 * - A spinner rotation scores 100, a bonus rotation 1100, and leaves the
 *   combo alone.
 *
 * Every judgement is counted in `statistics` under its result.
 */
export class StableScoreProcessor implements ScoreProcessor {
  /** ScoreV1 difficulty multiplier of the beatmap. */
  readonly difficultyMultiplier: number;
  /** Product of the score multipliers of the mods. */
  readonly modMultiplier: number;

  private readonly hidden: boolean;
  private totalScore = 0;
  private currentCombo = 0;
  private highestCombo = 0;
  private readonly counted: HitStatistics = {};

  constructor(beatmap: ProcessedBeatmap, mods: readonly AppliedMod[]) {
    const difficulty = beatmap.difficulty;
    this.difficultyMultiplier = difficultyMultiplier({
      hpDrainRate: difficulty.hpDrainRate,
      circleSize: difficulty.circleSize,
      overallDifficulty: difficulty.overallDifficulty,
      objectCount: beatmap.hitObjects.length,
      drainSeconds: scoringDrainSeconds(beatmap.hitObjects, beatmap.breaks),
    });
    this.modMultiplier = modScoreMultiplier(mods);
    this.hidden = hasMod(mods, 'HD');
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
    return computeGrade(hitCounts(this.counted), this.hidden);
  }

  apply(judgement: Judgement): ScoreChange {
    this.counted[judgement.result] = (this.counted[judgement.result] ?? 0) + 1;
    switch (judgement.type) {
      case 'object':
        return this.applyResult(judgement.result, judgement.object.kind !== 'slider');
      case 'sliderPoint': {
        const { result } = judgement;
        if (isHit(result)) {
          const scoreGained =
            judgement.point.kind === 'tick' ? SLIDER_TICK_SCORE : SLIDER_EDGE_SCORE;
          this.totalScore += scoreGained;
          this.increaseCombo();
          return { scoreGained, comboLost: 0 };
        }
        const keepsCombo = result === 'ignoreMiss' || result === 'smallTickMiss';
        return { scoreGained: 0, comboLost: keepsCombo ? 0 : this.breakCombo() };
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
    if (hit && addsCombo) this.increaseCombo();
    return { scoreGained, comboLost: hit ? 0 : this.breakCombo() };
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
