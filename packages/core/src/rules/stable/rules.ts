/** The rules of osu! stable, as far as the engine models them. */

import type { RuleSet } from '../types.ts';
import { StableHealthProcessor } from './health-processor.ts';
import { hitWindows, resolveClick, sliderPointsResult } from './judgement.ts';
import { StableScoreProcessor } from './score-processor.ts';
import { spinnerRequirement } from './spinner.ts';

/**
 * Interval of the evaluation grid (`RuleSet.evaluation`) the rules use for
 * now. Stable itself evaluates at replay frames only; switching to that is
 * a separate change.
 */
export const EVALUATION_INTERVAL = 8;

/**
 * Stable's rules: notelock, sliders judged by the share of scoring points
 * hit, ScoreV1 and a simplified health model. No mod changes the hit
 * windows or the spinners yet.
 */
export const stableRules: RuleSet = {
  id: 'stable',
  evaluation: { kind: 'fixedGrid', interval: EVALUATION_INTERVAL },
  inputsBeforeEvents: false,
  hitWindows: (difficulty) => hitWindows(difficulty.overallDifficulty),
  resolveClick,
  sliderResult: sliderPointsResult,
  spinnerRequirement: (difficulty, durationMs) =>
    spinnerRequirement(durationMs, difficulty.overallDifficulty),
  createScoreProcessor: (beatmap, mods) => new StableScoreProcessor(beatmap, mods),
  createHealthProcessor: (beatmap, mods) => new StableHealthProcessor(beatmap, mods),
};
