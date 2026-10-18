/** Score, combo and hit counts of a play, as the engine judges it. */

import { hitScore } from '../rules/scoring.ts';
import type { HitCounts, HitResult } from '../rules/scoring.ts';

export class ScoreTally {
  score = 0;
  combo = 0;
  maxCombo = 0;
  /** Number of 300s, 100s, 50s and misses. */
  readonly counts: HitCounts = { count300: 0, count100: 0, count50: 0, countMiss: 0 };

  private readonly difficultyMultiplier: number;
  private readonly modMultiplier: number;

  constructor(difficultyMultiplier: number, modMultiplier: number) {
    this.difficultyMultiplier = difficultyMultiplier;
    this.modMultiplier = modMultiplier;
  }

  /**
   * Counts and scores the result of a circle, slider or spinner and returns
   * the points gained. The combo counts the hits before this one; a hit adds
   * one to it unless `addsCombo` is false (a slider's own result: its scoring
   * points already did).
   */
  addResult(result: HitResult, addsCombo: boolean): number {
    const scoreGained = hitScore(result, this.combo, this.difficultyMultiplier, this.modMultiplier);
    this.score += scoreGained;
    if (result === 300) this.counts.count300++;
    else if (result === 100) this.counts.count100++;
    else if (result === 50) this.counts.count50++;
    else this.counts.countMiss++;
    if (result !== 0 && addsCombo) this.increaseCombo();
    return scoreGained;
  }

  /** A hit slider scoring point: its points and one more combo. */
  addPoint(points: number): void {
    this.score += points;
    this.increaseCombo();
  }

  /** Points that do not touch the combo (spinner rotations). */
  addBonus(points: number): void {
    this.score += points;
  }

  /** Resets the combo and returns the combo lost (0 when there was none). */
  breakCombo(): number {
    const lost = this.combo;
    this.combo = 0;
    return lost;
  }

  private increaseCombo(): void {
    this.combo++;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
  }
}
