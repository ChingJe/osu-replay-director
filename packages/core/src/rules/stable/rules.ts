/** The rules of osu! stable, as far as the engine models them. */

import type { AppliedMod } from '../mods.ts';
import type { RuleSet } from '../types.ts';
import { StableHealthProcessor } from './health-processor.ts';
import { hitWindows, resolveClick } from './judgement.ts';
import { StableScoreProcessor } from './score-processor.ts';
import { stableSliderRules } from './slider.ts';
import { spinnerRequirement } from './spinner.ts';
import { StableSpinnerModel } from './spinner-model.ts';

/**
 * Interval of the evaluation grid (`RuleSet.evaluation`) the rules use for
 * now. Stable itself evaluates at replay frames only; switching to that is
 * a separate change.
 */
export const EVALUATION_INTERVAL = 8;

/**
 * Stable's rules for `mods` (already normalised): notelock, sliders judged
 * by the share of scoring points hit, ScoreV1 and a simplified health model.
 * Everything scheduled happens at its own time, and an input comes after
 * what happens at the same millisecond. No mod changes the hit windows or
 * the spinners yet.
 *
 * `_replayVersion` is the game version of a replay (see `RulesOptions`).
 * The rules that changed between versions are not modelled yet, so every
 * version gets the same rules for now.
 */
export function createStableRules(mods: readonly AppliedMod[], _replayVersion?: number): RuleSet {
  return {
    client: 'stable',
    mods,
    evaluation: { kind: 'fixedGrid', interval: EVALUATION_INTERVAL },
    inputsBeforeEvents: false,
    timing: { scoringPoints: 'atTime', deadlines: 'atTime', maxPointsPerFrame: Infinity },
    hitWindows: (difficulty) => hitWindows(difficulty.overallDifficulty),
    resolveClick,
    slider: stableSliderRules,
    spinner: {
      createModel: (spinner, difficulty) =>
        new StableSpinnerModel(
          spinner,
          spinnerRequirement(spinner.endTime - spinner.time, difficulty.overallDifficulty),
        ),
    },
    createScoreProcessor: (beatmap) => new StableScoreProcessor(beatmap, mods),
    createHealthProcessor: (beatmap) => new StableHealthProcessor(beatmap, mods),
  };
}
