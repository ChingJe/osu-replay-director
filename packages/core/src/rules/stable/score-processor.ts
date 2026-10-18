/** Stable's ScoreV1 score, combo and hit counts of a play. */

import type { ProcessedBeatmap } from '../../objects/types.ts';
import { hasMod } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import type {
  Grade,
  HitCounts,
  HitResult,
  Judgement,
  ScoreChange,
  ScoreProcessor,
} from '../types.ts';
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
 *   one combo; a missed one breaks the combo, except the tail.
 * - A spinner rotation scores 100, a bonus rotation 1100, and leaves the
 *   combo alone.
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
  private readonly hitCounts: HitCounts = { count300: 0, count100: 0, count50: 0, countMiss: 0 };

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

  get counts(): Readonly<HitCounts> {
    return this.hitCounts;
  }

  get accuracy(): number {
    return accuracy(this.hitCounts);
  }

  /** Silver SS and S with Hidden. */
  get grade(): Grade {
    return computeGrade(this.hitCounts, this.hidden);
  }

  apply(judgement: Judgement): ScoreChange {
    switch (judgement.type) {
      case 'object':
        return this.applyResult(judgement.result, judgement.object.kind !== 'slider');
      case 'sliderPoint': {
        const kind = judgement.point.kind;
        if (judgement.hit) {
          const scoreGained = kind === 'tick' ? SLIDER_TICK_SCORE : SLIDER_EDGE_SCORE;
          this.totalScore += scoreGained;
          this.increaseCombo();
          return { scoreGained, comboLost: 0 };
        }
        // A missed tail keeps the combo.
        return { scoreGained: 0, comboLost: kind === 'tail' ? 0 : this.breakCombo() };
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
    const scoreGained = hitScore(
      result,
      this.currentCombo,
      this.difficultyMultiplier,
      this.modMultiplier,
    );
    this.totalScore += scoreGained;
    if (result === 300) this.hitCounts.count300++;
    else if (result === 100) this.hitCounts.count100++;
    else if (result === 50) this.hitCounts.count50++;
    else this.hitCounts.countMiss++;
    if (result !== 0 && addsCombo) this.increaseCombo();
    return { scoreGained, comboLost: result === 0 ? this.breakCombo() : 0 };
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
