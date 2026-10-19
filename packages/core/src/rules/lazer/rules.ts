/** The rules of osu!lazer, as far as the engine models them. */

import { resultWindows, untruncatedResultWindows } from '../hit-windows.ts';
import { clockRate, hasMod, modSetting } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import type { RuleSet } from '../types.ts';
import { lazerClickResolver } from './clicks.ts';
import { RELEASE_2025_710, RELEASE_2026_620, lazerRelease } from './releases.ts';
import type { ReleaseHints } from './releases.ts';
import type { LazerSliderStyle } from './judgements.ts';
import { LazerHealthProcessor } from './health.ts';
import type { LazerFailOverride } from './health.ts';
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

/** Whether a play of release `release` (null: unknown) with score version `replayVersion` has the rebalanced multipliers. */
function rebalancedMultipliers(release: number | null, replayVersion?: number): boolean {
  if (replayVersion !== undefined && replayVersion >= REBALANCED_MULTIPLIERS_VERSION) return true;
  return release === null || release >= RELEASE_2026_620;
}

/** How sliders are judged under `mods`, in a play of release `release` (null: unknown). */
function sliderStyle(mods: readonly AppliedMod[], release: number | null): LazerSliderStyle {
  if (hasMod(mods, 'ST')) {
    return release !== null && release < RELEASE_2025_710 ? 'strictCircleTail' : 'strict';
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
 *   truncated before release 2025.710.0).
 * - `StartTimeOrderedHitPolicy` (a hit misses every earlier unjudged
 *   object), or the classic note lock with the Classic mod.
 * - Slider heads judged like circles, nothing judged before the head and
 *   the late head's passed points judged at once, tails from 36 ms before
 *   the end; with the Classic mod's slider setting the stable-like slider
 *   (see `LazerSliderStyle`).
 * - Rules that changed with a release follow the one `hints` tell of (see
 *   `lazerRelease`); the current rules when they tell nothing.
 * - Spinners turned by the cursor without a speed limit, standardised
 *   scoring with the mod multipliers of the play (the rebalanced ones
 *   for score version 30000017 on, from release 2026.620.0 on, and when
 *   the release is not known), and lazer's health (the classic one with the
 *   Classic mod's `classic_health`).
 */
export function createLazerRules(
  mods: readonly AppliedMod[],
  replayVersion?: number,
  hints: ReleaseHints = {},
): RuleSet {
  const release = lazerRelease(hints);
  const windowsOf =
    release !== null && release < RELEASE_2025_710 ? untruncatedResultWindows : resultWindows;
  const classic = hasMod(mods, 'CL');
  const sliders = sliderStyle(mods, release);
  const classicNoteLock = classic && flag(mods, 'CL', 'classic_note_lock', true);
  const classicHealth = classic && flag(mods, 'CL', 'classic_health', true);
  const rate = clockRate(mods);
  const rebalanced = rebalancedMultipliers(release, replayVersion);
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
        suddenDeath: hasMod(mods, 'SD'),
        failOnSliderTail: flag(mods, 'SD', 'fail_on_slider_tail', false),
        perfect: hasMod(mods, 'PF'),
        failOverrides: failOverrides(mods),
        accuracyChallenge: accuracyChallenge(mods),
        spinnerRequirement: (spinner) =>
          lazerSpinnerRequirement(spinner, beatmap.difficulty.overallDifficulty),
      }),
  };
}

/**
 * NF and EZ (with its `retries`, 2 by default), in the order lazer lists
 * them, EZ first: the play's own order is not kept with the mods.
 */
function failOverrides(mods: readonly AppliedMod[]): LazerFailOverride[] {
  const overrides: LazerFailOverride[] = [];
  if (hasMod(mods, 'EZ')) {
    const retries = modSetting(mods, 'EZ', 'retries');
    overrides.push({ extraLives: typeof retries === 'number' ? retries : EASY_EXTRA_LIVES });
  }
  if (hasMod(mods, 'NF')) overrides.push('noFail');
  return overrides;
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
