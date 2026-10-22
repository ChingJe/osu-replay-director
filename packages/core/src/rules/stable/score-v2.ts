/**
 * Stable's ScoreV2 (the SV2 mod). Neither client's source is public for
 * it and no ScoreV2 replay was available to check it against, so this
 * follows the formula as the community documents it:
 *
 *     round((700,000 × combo portion / its maximum
 *            + 300,000 × accuracy^10 × judged objects / all objects
 *            + bonus) × mod multiplier)
 *
 * - The combo portion grows with every hit that counts towards the combo:
 *   by its value times `1 + combo / 10`, the combo counted after the hit.
 *   Circles, sliders and spinners are worth their result (300, 100, 50),
 *   slider heads, repeats and tails 30, ticks 10. Its maximum is that of a
 *   play that hits everything.
 * - The accuracy is ScoreV1's, in single precision.
 * - The bonus is what spinners score beyond their result (as in ScoreV1).
 *
 * Combo, statistics, accuracy and grade are ScoreV1's.
 */

import type { ProcessedBeatmap } from '../../objects/types.ts';
import type { AppliedMod } from '../../mods.ts';
import { isHit, isIgnored } from '../results.ts';
import type { HitStatistics } from '../results.ts';
import type { Grade, Judgement, ScoreChange, ScoreProcessor } from '../types.ts';
import { StableScoreProcessor } from './score-processor.ts';
import { SLIDER_EDGE_SCORE, SLIDER_TICK_SCORE, modScoreMultiplier } from './scoring.ts';

/** The share of the score that the combo can earn. */
const COMBO_SHARE = 700_000;
/** The share of the score that accuracy can earn. */
const ACCURACY_SHARE = 300_000;

/** What a hit adds to the combo portion with the combo (after it) at `combo`. */
function comboPortionOf(value: number, combo: number): number {
  return value * (1 + combo / 10);
}

/**
 * The combo portion of a play that hits everything: every object in
 * beatmap order, a slider's points before its own result.
 */
export function maxComboPortion(beatmap: ProcessedBeatmap): number {
  let combo = 0;
  let portion = 0;
  for (const object of beatmap.hitObjects) {
    if (object.kind === 'slider') {
      for (const event of object.events) {
        combo++;
        portion += comboPortionOf(
          event.kind === 'tick' ? SLIDER_TICK_SCORE : SLIDER_EDGE_SCORE,
          combo,
        );
      }
    } else {
      combo++;
    }
    portion += comboPortionOf(300, combo);
  }
  return portion;
}

export class StableScoreV2Processor implements ScoreProcessor {
  /** Product of the ScoreV2 multipliers of the mods. */
  readonly modMultiplier: number;

  private readonly legacy: StableScoreProcessor;
  private readonly maxPortion: number;
  private readonly objectCount: number;
  private comboPortion = 0;
  private bonus = 0;
  private judgedObjects = 0;
  private totalScore = 0;

  constructor(beatmap: ProcessedBeatmap, mods: readonly AppliedMod[]) {
    this.legacy = new StableScoreProcessor(beatmap, mods);
    this.modMultiplier = modScoreMultiplier(mods);
    this.maxPortion = maxComboPortion(beatmap);
    this.objectCount = beatmap.hitObjects.length;
  }

  get score(): number {
    return this.totalScore;
  }

  get combo(): number {
    return this.legacy.combo;
  }

  get maxCombo(): number {
    return this.legacy.maxCombo;
  }

  get statistics(): Readonly<HitStatistics> {
    return this.legacy.statistics;
  }

  get accuracy(): number {
    return this.legacy.accuracy;
  }

  get grade(): Grade {
    return this.legacy.grade;
  }

  apply(judgement: Judgement): ScoreChange {
    const { comboLost, scoreGained: legacyGain } = this.legacy.apply(judgement);
    const { result } = judgement;
    if (!isIgnored(result)) {
      switch (judgement.type) {
        case 'object':
          if (typeof result === 'number') {
            this.judgedObjects++;
            if (result > 0) this.comboPortion += comboPortionOf(result, this.legacy.combo);
          }
          break;
        case 'sliderPoint':
          if (isHit(result)) {
            const value = judgement.point.kind === 'tick' ? SLIDER_TICK_SCORE : SLIDER_EDGE_SCORE;
            this.comboPortion += comboPortionOf(value, this.legacy.combo);
          }
          break;
        case 'spinnerSpin':
          this.bonus += legacyGain;
          break;
      }
    }
    const before = this.totalScore;
    this.totalScore = this.compute();
    return { scoreGained: this.totalScore - before, comboLost };
  }

  private compute(): number {
    const combo = this.maxPortion > 0 ? this.comboPortion / this.maxPortion : 0;
    const accuracy = Math.fround(this.legacy.accuracy);
    const progress = this.objectCount > 0 ? this.judgedObjects / this.objectCount : 0;
    const raw = COMBO_SHARE * combo + ACCURACY_SHARE * accuracy ** 10 * progress + this.bonus;
    return Math.round(raw * this.modMultiplier);
  }
}
