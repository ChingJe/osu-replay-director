/** The rules of osu!lazer, as far as the engine models them. */

import { resultWindows, untruncatedResultWindows } from '../hit-windows.ts';
import { clockRate, hasMod, modSetting } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import type { RuleSet } from '../types.ts';
import { lazerClickResolver } from './clicks.ts';
import type { LazerSliderStyle } from './judgements.ts';
import { LazerHealthProcessor } from './health.ts';
import { inputBlockingFilter } from './input-blocking.ts';
import { REBALANCED_MULTIPLIERS_VERSION, lazerScoreMultiplier } from './multipliers.ts';
import { LazerScoreProcessor } from './score-processor.ts';
import { lazerSliderRules } from './slider.ts';
import { LazerSpinnerModel, lazerSpinnerRequirement } from './spinner.ts';

/**
 * Mods lazer's rules judge as the game does: `processBeatmap` applies what
 * HR, EZ, DA and MR change in the beatmap; the rules handle the speed mods
 * (any `speed_change`), the Classic mod's settings, spun-out spinners,
 * failing and extra lives; the others change nothing the engine judges
 * (lazer records the clicks of RX and the cursor of AP in its replays).
 */
export const LAZER_SUPPORTED_MODS: ReadonlySet<string> = new Set([
  'NF',
  'EZ',
  'TD',
  'HD',
  'HR',
  'SD',
  'DT',
  'RX',
  'HT',
  'NC',
  'FL',
  'SO',
  'AP',
  'PF',
  'SV2',
  'DC',
  'CL',
  'DA',
  'MR',
  'TC',
  'BL',
  'NS',
  'MU',
  'AL',
  'SG',
  'ST',
  'AC',
]);

/**
 * Supported mods (see `LAZER_SUPPORTED_MODS`) whose rules follow lazer's
 * source but were not checked against replays the game recorded with them:
 * none were available.
 */
export const LAZER_UNVERIFIED_MODS: ReadonlySet<string> = new Set(['SV2']);

/** The default of a boolean setting of `acronym`. */
function flag(
  mods: readonly AppliedMod[],
  acronym: string,
  name: string,
  fallback: boolean,
): boolean {
  const value = modSetting(mods, acronym, name);
  return typeof value === 'boolean' ? value : fallback;
}

/** Hittable range of the classic note lock with Autopilot, less than the miss window by this. */
const AUTOPILOT_HITTABLE_REDUCTION = 200;
/** EZ's extra lives by default. */
const EASY_EXTRA_LIVES = 2;

/**
 * The day of release 2025.710.0, which changed two rules: lazer truncates
 * its hit windows to whole milliseconds as stable does (ppy/osu pull
 * request 33882), where plays before it were judged with the exact
 * windows; and Strict Tracking judges the tail as a tail that a miss turns
 * into a large tick miss (pull request 33752), where it was judged like a
 * circle. Replays recorded on either side show the change (see the replay
 * verification tool).
 */
const RELEASE_2025_710 = Date.UTC(2025, 6, 10);

/**
 * The day of release 2026.620.0, the first to score with the rebalanced
 * mod multipliers (ppy/osu pull request 37967). Its replays still carry
 * score version 30000016: the version that marks the change came later.
 */
const RELEASE_2026_620 = Date.UTC(2026, 5, 20);

/** Whether a play from `playedAt` with score version `replayVersion` has the rebalanced multipliers. */
function rebalancedMultipliers(replayVersion?: number, playedAt?: number): boolean {
  if (replayVersion !== undefined && replayVersion >= REBALANCED_MULTIPLIERS_VERSION) return true;
  if (playedAt !== undefined) return playedAt >= RELEASE_2026_620;
  return replayVersion === undefined;
}

/** How sliders are judged under `mods`, in a play from `playedAt`. */
function sliderStyle(mods: readonly AppliedMod[], playedAt: number | undefined): LazerSliderStyle {
  if (hasMod(mods, 'ST')) {
    return playedAt !== undefined && playedAt < RELEASE_2025_710 ? 'strictCircleTail' : 'strict';
  }
  const classic = hasMod(mods, 'CL') && flag(mods, 'CL', 'no_slider_head_accuracy', true);
  return classic ? 'classic' : 'default';
}

/**
 * Lazer's rules for `mods` (already normalised), judged on the frames of a
 * replay: lazer also judges between frames, at whatever moments its display
 * updated, which a replay does not record.
 *
 * - Every frame: its clicks, then the tracking of sliders and the turning
 *   of spinners, then everything due by the frame, any number of slider
 *   points at once. Hit windows as stable's, compared with `<=` (not
 *   truncated for plays before `playedAt` 2025-07-10).
 * - `StartTimeOrderedHitPolicy` (a hit misses every earlier unjudged
 *   object), or the classic note lock with the Classic mod.
 * - Slider heads judged like circles, nothing judged before the head and
 *   the late head's passed points judged at once, tails from 36 ms before
 *   the end; with the Classic mod's slider setting the stable-like slider
 *   (see `LazerSliderStyle`).
 * - Spinners turned by the cursor without a speed limit, standardised
 *   scoring with the mod multipliers of the play (the rebalanced ones
 *   for score version 30000017 on, plays from 2026-06-20 on, and when
 *   neither is known), and lazer's health (the classic one with the
 *   Classic mod's `classic_health`).
 */
export function createLazerRules(
  mods: readonly AppliedMod[],
  replayVersion?: number,
  playedAt?: number,
): RuleSet {
  const windowsOf =
    playedAt !== undefined && playedAt < RELEASE_2025_710
      ? untruncatedResultWindows
      : resultWindows;
  const classic = hasMod(mods, 'CL');
  const sliders = sliderStyle(mods, playedAt);
  const classicNoteLock = classic && flag(mods, 'CL', 'classic_note_lock', true);
  const classicHealth = classic && flag(mods, 'CL', 'classic_health', true);
  const rate = clockRate(mods);
  const rebalanced = rebalancedMultipliers(replayVersion, playedAt);
  const retries = modSetting(mods, 'EZ', 'retries');
  return {
    client: 'lazer',
    mods,
    evaluation: { kind: 'frames' },
    failAnimation: 0,
    inputsBeforeEvents: true,
    timing: {
      scoringPoints: 'atNextFrame',
      deadlines: 'atNextFrame',
      maxPointsPerFrame: Number.POSITIVE_INFINITY,
    },
    hitWindows: (difficulty) => {
      const windows = windowsOf(difficulty.overallDifficulty);
      // Missed once a frame comes later than the 50 window.
      return { ...windows, missAfter: windows.hit50 };
    },
    resolveClick: lazerClickResolver({
      classicNoteLock,
      classicHeads: sliders === 'classic',
      hittableRange: 400 - (hasMod(mods, 'AP') ? AUTOPILOT_HITTABLE_REDUCTION : 0),
    }),
    ...(hasMod(mods, 'AL') || hasMod(mods, 'SG')
      ? {
          createClickFilter: (beatmap, hitWindows) =>
            inputBlockingFilter(beatmap, hitWindows, hasMod(mods, 'AL')),
        }
      : {}),
    slider: lazerSliderRules(sliders),
    spinner: {
      createModel: (spinner, difficulty) =>
        new LazerSpinnerModel(
          spinner,
          lazerSpinnerRequirement(spinner, difficulty.overallDifficulty),
          {
            clockRate: rate,
            spunOut: hasMod(mods, 'SO'),
          },
        ),
    },
    createScoreProcessor: (beatmap) =>
      new LazerScoreProcessor(beatmap, {
        sliders,
        silver: hasMod(mods, 'HD') || hasMod(mods, 'FL'),
        multiplier: lazerScoreMultiplier(mods, rebalanced, beatmap.baseDifficulty),
        spinnerRequirement: (spinner) =>
          lazerSpinnerRequirement(spinner, beatmap.difficulty.overallDifficulty),
      }),
    createHealthProcessor: (beatmap) =>
      new LazerHealthProcessor(beatmap, {
        classicHealth,
        sliders,
        noFail: hasMod(mods, 'NF'),
        suddenDeath: hasMod(mods, 'SD'),
        failOnSliderTail: flag(mods, 'SD', 'fail_on_slider_tail', false),
        perfect: hasMod(mods, 'PF'),
        extraLives: hasMod(mods, 'EZ')
          ? typeof retries === 'number'
            ? retries
            : EASY_EXTRA_LIVES
          : 0,
        accuracyChallenge: accuracyChallenge(mods),
        spinnerRequirement: (spinner) =>
          lazerSpinnerRequirement(spinner, beatmap.difficulty.overallDifficulty),
      }),
  };
}

/** Accuracy Challenge's settings: 90 % of the best accuracy still possible by default. */
function accuracyChallenge(
  mods: readonly AppliedMod[],
): { minimum: number; maximumAchievable: boolean } | null {
  if (!hasMod(mods, 'AC')) return null;
  const minimum = modSetting(mods, 'AC', 'minimum_accuracy');
  // `AccuracyMode`: MaximumAchievable (0, the default) or Standard (1).
  const mode = String(modSetting(mods, 'AC', 'accuracy_judge_mode') ?? '0').toLowerCase();
  return {
    minimum: typeof minimum === 'number' ? minimum : 0.9,
    maximumAchievable: mode !== '1' && mode !== 'standard',
  };
}
