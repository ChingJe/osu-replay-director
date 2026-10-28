/** The rules of osu! stable, as far as the engine models them. */

import { clockRate, hasMod } from '../../mods.ts';
import type { AppliedMod } from '../../mods.ts';
import type { RuleSet } from '../types.ts';
import { StableHealthProcessor } from './health-processor.ts';
import { hitWindows, resolveClick, scoreV2SliderResult } from './judgement.ts';
import { StableScoreProcessor } from './score-processor.ts';
import { StableScoreV2Processor } from './score-v2.ts';
import { stableSliderRules } from './slider.ts';
import { spinnerDuration, spinnerHalfSpins, spinnerRequirement } from './spinner.ts';
import { StableSpinnerModel } from './spinner-model.ts';

/**
 * How long stable's fail animation lets the game go on, in real
 * milliseconds: the objects that come due meanwhile are missed and counted
 * in the score. Under DT and HT the beatmap's clock runs faster or slower
 * through it, like the music.
 *
 * Fitted on failed stable replays: their frames end at the fail, and the
 * misses in their header beyond the engine's are the objects due within
 * the animation (circles at the end of their 50 window, sliders and
 * spinners at their end). Any length from 1230 to 1255 ms reproduces the
 * most headers (at 1240 ms 33 of 48; 8 more are one miss off, the rest are
 * judged differently before the fail); single replays allow lengths from
 * about 1180 to 1310 ms, so the game's own length is not quite constant. The DT replays
 * fit the real-time length (1.5 times as much of the beatmap), not the same
 * length of beatmap time.
 */
const FAIL_ANIMATION = 1240;

/**
 * Mods stable's rules judge as the game does: `processBeatmap` applies what
 * HR and EZ change in the beatmap, the rules handle what the others change
 * (speed, spun-out spinners, failing, extra lives, ScoreV2), and
 * `assistedFrames` rebuilds the clicks that Relax replays leave out. AP is
 * not among them: its cursor can only be approximated.
 */
export const STABLE_SUPPORTED_MODS: ReadonlySet<string> = new Set([
  'CL',
  'NF',
  'EZ',
  'HR',
  'RX',
  'SV2',
  'HD',
  'FL',
  'DT',
  'NC',
  'HT',
  'DC',
  'SD',
  'PF',
  'SO',
  'TD',
]);

/** Mods stable's rules judge only approximately (see `STABLE_SUPPORTED_MODS`). */
export const STABLE_APPROXIMATED_MODS: ReadonlySet<string> = new Set(['AP']);

/**
 * Supported mods (see `STABLE_SUPPORTED_MODS`) whose rules follow their
 * documentation but have never been checked against a replay the game
 * recorded with them: no such replay was available.
 */
export const STABLE_UNVERIFIED_MODS: ReadonlySet<string> = new Set(['RX', 'SV2']);

/**
 * Stable changed its spinners in its build of 2019-05-10. This is the only
 * version boundary the rules apply. The earlier change of 2019-05-06, to
 * when deadlines are judged (see `JudgementTiming`), is not applied: these
 * rules judge everything at frames for every version, and the replay
 * verification reports the replays from before and after it separately.
 */
const SPINNER_RULES_CHANGE = 20190510;

/**
 * Stable's rules for `mods` (already normalised), as its replays show them
 * (the replay verification tool measures how well they do):
 *
 * - Everything is judged at frames: a frame's clicks first, then the
 *   tracking of sliders and the turning of spinners, then the scoring
 *   points, deadlines and ends due by the frame, at most one scoring point
 *   of a slider per frame. Nothing happens between frames.
 * - Hit windows in whole milliseconds, stable's notelock, sliders tracked
 *   by the keys that own them and judged by the share of points hit,
 *   spinners counted in half rotations with a smoothed speed, ScoreV1 (or
 *   ScoreV2 with SV2, which also caps a slider by its head's timing), and
 *   stable's health bar.
 *
 * `replayVersion` is the game version of a replay: spinners of builds
 * before 2019-05-10 follow the old rules. `recordedFail`: see
 * `RulesOptions.recordedFail` (null: health decides).
 */
export function createStableRules(
  mods: readonly AppliedMod[],
  replayVersion?: number,
  recordedFail: boolean | null = null,
): RuleSet {
  const oldSpinners = replayVersion !== undefined && replayVersion < SPINNER_RULES_CHANGE;
  const scoreV2 = hasMod(mods, 'SV2');
  return {
    client: 'stable',
    mods,
    evaluation: { kind: 'frames' },
    updates: { kind: 'frames' },
    failAnimation: FAIL_ANIMATION,
    recordedFail,
    inputsBeforeEvents: true,
    timing: { scoringPoints: 'atNextFrame', deadlines: 'atNextFrame', maxPointsPerFrame: 1 },
    hitWindows: (difficulty) => hitWindows(difficulty.overallDifficulty),
    resolveClick,
    slider: scoreV2 ? { ...stableSliderRules, result: scoreV2SliderResult } : stableSliderRules,
    spinner: {
      createModel: (spinner, difficulty) =>
        new StableSpinnerModel(
          spinner,
          spinnerRequirement(spinnerDuration(spinner), difficulty.overallDifficulty, oldSpinners),
          { clockRate: clockRate(mods), spunOut: hasMod(mods, 'SO'), oldFirstFrame: oldSpinners },
        ),
    },
    createScoreProcessor: (beatmap) =>
      scoreV2 ? new StableScoreV2Processor(beatmap, mods) : new StableScoreProcessor(beatmap, mods),
    createHealthProcessor: (beatmap) =>
      new StableHealthProcessor(beatmap, {
        mods,
        oldSpinners,
        decidesFail: recordedFail === null,
        spinnerHalfSpins: (spinner) =>
          spinnerHalfSpins(spinnerDuration(spinner), beatmap.difficulty.overallDifficulty),
      }),
  };
}
