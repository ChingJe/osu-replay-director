/** Score, combo and hit counts of a play, as the engine judges it. */

import { hitScore } from '../rules/scoring.ts';
import type { HitCounts, HitResult } from '../rules/scoring.ts';

export class ScoreTally {
  private totalScore = 0;
  private currentCombo = 0;
  private highestCombo = 0;
  private readonly hitCounts: HitCounts = { count300: 0, count100: 0, count50: 0, countMiss: 0 };

  private readonly difficultyMultiplier: number;
  private readonly modMultiplier: number;

  constructor(difficultyMultiplier: number, modMultiplier: number) {
    this.difficultyMultiplier = difficultyMultiplier;
    this.modMultiplier = modMultiplier;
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

  /** Number of 300s, 100s, 50s and misses (live view, do not modify). */
  get counts(): Readonly<HitCounts> {
    return this.hitCounts;
  }

  /**
   * Counts and scores the result of a circle, slider or spinner and returns
   * the points gained. The combo counts the hits before this one; a hit adds
   * one to it unless `addsCombo` is false (a slider's own result: its scoring
   * points already did).
   */
  addResult(result: HitResult, addsCombo: boolean): number {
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
    return scoreGained;
  }

  /** A hit slider scoring point: its points and one more combo. */
  addPoint(points: number): void {
    this.totalScore += points;
    this.increaseCombo();
  }

  /** Points that do not touch the combo (spinner rotations). */
  addBonus(points: number): void {
    this.totalScore += points;
  }

  /** Resets the combo and returns the combo lost (0 when there was none). */
  breakCombo(): number {
    const lost = this.currentCombo;
    this.currentCombo = 0;
    return lost;
  }

  private increaseCombo(): void {
    this.currentCombo++;
    if (this.currentCombo > this.highestCombo) this.highestCombo = this.currentCombo;
  }
}
