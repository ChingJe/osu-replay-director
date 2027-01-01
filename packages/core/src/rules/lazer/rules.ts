/** The rules of osu!lazer, as far as the engine models them. */

import { MISS_WINDOW, resultWindows, untruncatedResultWindows } from '../hit-windows.ts';
import {
  booleanSetting,
  clockRate,
  findMod,
  hasMod,
  hasSilverGrades,
  numberSetting,
} from '../../mods.ts';
import type { AppliedMod } from '../../mods.ts';
import type { ProcessedBeatmap } from '../../objects/types.ts';
import type { RuleSet } from '../types.ts';
import { lazerClickResolver } from './clicks.ts';
import {
  REBALANCED_MULTIPLIERS_VERSION,
  RELEASE_2024_519,
  RELEASE_2025_530,
  RELEASE_2025_710,
  RELEASE_2026_620,
  lazerRelease,
} from './releases.ts';
import type { ReleaseHints } from './releases.ts';
import type { LazerSliderStyle } from './judgements.ts';
import { LazerHealthProcessor } from './health.ts';
import type { LazerFailOverride } from './health.ts';
import { inputBlockingFilter } from './input-blocking.ts';
import { lazerScoreMultiplier } from './multipliers.ts';
import { LazerScoreProcessor } from './score-processor.ts';
import { lazerSliderRules } from './slider.ts';
import { LAZER_RPM_WINDOW, LazerSpinnerModel, lazerSpinnerRequirement } from './spinner.ts';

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

/** Hittable range of the classic note lock with Autopilot, less than the miss window by this. */
const AUTOPILOT_HITTABLE_REDUCTION = 200;
/** EZ's extra lives by default. */
const EASY_EXTRA_LIVES = 2;

/**
 * Whether a play of release `release` (null: unknown) with score version
 * `replayVersion` has the rebalanced multipliers.
 */
function rebalancedMultipliers(release: number | null, replayVersion?: number): boolean {
  if (replayVersion !== undefined && replayVersion >= REBALANCED_MULTIPLIERS_VERSION) return true;
  return release === null || release >= RELEASE_2026_620;
}

/**
 * Whether a play is judged at its recorded frames only (see
 * `RELEASE_2025_530`): a replay recorded by release 2025.530.0 or later.
 * A replay whose release is unknown is taken as recent, like the other
 * rules take it: without a plausible date or client version, its score
 * version tells nothing earlier, and from 30000017 on it is from 2026 at
 * least. A play that is not a replay at all (nothing tells of a recording:
 * Auto, live input) has no frames recorded at its judgements, and is
 * judged at every update, as lazer judges live play.
 */
function judgedAtRecordedFrames(
  release: number | null,
  replayVersion: number | undefined,
  hints: ReleaseHints,
): boolean {
  if (release !== null) return release >= RELEASE_2025_530;
  return (
    replayVersion !== undefined || hints.playedAt !== undefined || hints.clientVersion !== undefined
  );
}

/** How sliders are judged under `mods`, in a play of release `release` (null: unknown). */
function sliderStyle(mods: readonly AppliedMod[], release: number | null): LazerSliderStyle {
  if (hasMod(mods, 'ST')) {
    return release !== null && release < RELEASE_2025_710 ? 'strictCircleTail' : 'strict';
  }
  const classic = findMod(mods, 'CL');
  const classicSliders =
    classic !== undefined && booleanSetting(classic, 'no_slider_head_accuracy', true);
  return classicSliders ? 'classic' : 'default';
}

/**
 * The real milliseconds between two of lazer's display updates by default.
 * A replay does not record the rate the game updated at while it was
 * played, and lazer judges at every update. Updating every millisecond (a
 * replay's frames are whole milliseconds apart) reproduces the recorded
 * statistics of real replays best: about as well as every half or every
 * two milliseconds, better than 240, 144 or 60 updates a second.
 */
const LAZER_DISPLAY_INTERVAL = 1;
/**
 * Lazer writes a replay frame's time rounded to a whole millisecond
 * (`LegacyScoreEncoder`), so the frame it records at a judgement may say a
 * time up to half a millisecond before the judgement.
 */
const RECORDED_FRAME_TOLERANCE = 0.5;
/** The shortest display interval accepted (ms): shorter ones only make judging slower. */
export const MIN_DISPLAY_INTERVAL = 0.1;

/**
 * Lazer's rules for `mods` (already normalised). Lazer judges a replay at
 * every display update, `displayInterval` real milliseconds apart, as well
 * as at its frames (see `FrameUpdates`).
 *
 * - Every frame: its clicks, then the tracking of sliders and the turning
 *   of spinners, then everything due by the frame, any number of slider
 *   points at once. From release 2025.530.0, which records a frame at
 *   every judgement, a replay's slider points and ends and the deadlines
 *   of circles and heads are judged at recorded frames only
 *   (`RecordedFrameJudging`).
 *   Hit windows as stable's, compared with `<=` (not truncated before
 *   release 2025.710.0).
 * - `StartTimeOrderedHitPolicy` (a hit misses every earlier unjudged
 *   object), or the classic note lock with the Classic mod.
 * - Slider heads judged like circles, nothing judged before the head and
 *   the late head's passed points judged at once, tails from 36 ms before
 *   the end; with the Classic mod's slider setting the stable-like slider
 *   (see `LazerSliderStyle`).
 * - Rules that changed with a release follow the one `hints` or the score
 *   version tell of (see `lazerRelease`); the current rules when they
 *   tell nothing.
 * - `continuesAfterFail`: a play that kept going after its fail (see
 *   `RulesOptions.continuesAfterFail`); health only marks it failed.
 * - Spinners turned by the cursor without a speed limit, standardised
 *   scoring with the mod multipliers of the play (the rebalanced ones
 *   for score version 30000017 on, from release 2026.620.0 on, and when
 *   the release is not known; rounded once before release 2024.519.0), and
 *   lazer's health (the classic one with the Classic mod's
 *   `classic_health`).
 */
export function createLazerRules(
  mods: readonly AppliedMod[],
  replayVersion?: number,
  hints: ReleaseHints = {},
  displayInterval: number = LAZER_DISPLAY_INTERVAL,
  continuesAfterFail = false,
): RuleSet {
  if (!(displayInterval >= MIN_DISPLAY_INTERVAL) || !Number.isFinite(displayInterval)) {
    throw new RangeError(
      `The display interval must be at least ${MIN_DISPLAY_INTERVAL} ms, not ${displayInterval}.`,
    );
  }
  const release = lazerRelease(hints, replayVersion);
  const windowsOf =
    release !== null && release < RELEASE_2025_710 ? untruncatedResultWindows : resultWindows;
  const classic = findMod(mods, 'CL');
  const sliders = sliderStyle(mods, release);
  const classicNoteLock =
    classic !== undefined && booleanSetting(classic, 'classic_note_lock', true);
  const classicHealth = classic !== undefined && booleanSetting(classic, 'classic_health', true);
  const rate = clockRate(mods);
  const rebalanced = rebalancedMultipliers(release, replayVersion);
  const scoreProcessor = (beatmap: ProcessedBeatmap, newest: boolean): LazerScoreProcessor =>
    new LazerScoreProcessor(beatmap, {
      sliders,
      silver: hasSilverGrades(mods),
      multiplier: lazerScoreMultiplier(mods, newest || rebalanced, beatmap.baseDifficulty),
      roundOnce: !newest && release !== null && release < RELEASE_2024_519,
      spinnerRequirement: (spinner) =>
        lazerSpinnerRequirement(spinner, beatmap.difficulty.overallDifficulty),
    });
  return {
    client: 'lazer',
    mods,
    evaluation: { kind: 'frames' },
    // The display's interval is real time; the clock runs `rate` times as fast.
    updates: { kind: 'display', interval: displayInterval * rate },
    failAnimation: 0,
    recordedFail: null,
    failEndsPlay: !continuesAfterFail,
    inputsBeforeEvents: true,
    timing: {
      scoringPoints: 'atNextFrame',
      deadlines: 'atNextFrame',
      maxPointsPerFrame: Number.POSITIVE_INFINITY,
      ...(judgedAtRecordedFrames(release, replayVersion, hints)
        ? { recordedFrames: { tolerance: RECORDED_FRAME_TOLERANCE } }
        : {}),
    },
    hitWindows: (difficulty) => {
      const windows = windowsOf(difficulty.overallDifficulty);
      // Missed once a frame comes later than the 50 window.
      return { ...windows, missAfter: windows.hit50 };
    },
    resolveClick: lazerClickResolver({
      classicNoteLock,
      classicHeads: sliders === 'classic',
      hittableRange: MISS_WINDOW - (hasMod(mods, 'AP') ? AUTOPILOT_HITTABLE_REDUCTION : 0),
    }),
    ...(hasMod(mods, 'AL') || hasMod(mods, 'SG')
      ? {
          createClickFilter: (beatmap, hitWindows) =>
            inputBlockingFilter(beatmap, hitWindows, hasMod(mods, 'AL')),
        }
      : {}),
    slider: lazerSliderRules(sliders),
    spinner: {
      rpmWindow: LAZER_RPM_WINDOW,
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
    createScoreProcessor: (beatmap) => scoreProcessor(beatmap, false),
    createNewestScoreProcessor: (beatmap) => scoreProcessor(beatmap, true),
    createHealthProcessor: (beatmap) =>
      new LazerHealthProcessor(beatmap, {
        classicHealth,
        sliders,
        suddenDeath: hasMod(mods, 'SD'),
        failOnSliderTail: booleanSetting(findMod(mods, 'SD'), 'fail_on_slider_tail', false),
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
  const easy = findMod(mods, 'EZ');
  if (easy) overrides.push({ extraLives: numberSetting(easy, 'retries', EASY_EXTRA_LIVES) });
  if (hasMod(mods, 'NF')) overrides.push('noFail');
  return overrides;
}

/** Accuracy Challenge's settings: 90 % of the best accuracy still possible by default. */
function accuracyChallenge(
  mods: readonly AppliedMod[],
): { minimum: number; maximumAchievable: boolean } | null {
  const challenge = findMod(mods, 'AC');
  if (!challenge) return null;
  // `AccuracyMode`: MaximumAchievable (0, the default) or Standard (1).
  const mode = String(challenge.settings?.accuracy_judge_mode ?? '0').toLowerCase();
  return {
    minimum: numberSetting(challenge, 'minimum_accuracy', 0.9),
    maximumAchievable: mode !== '1' && mode !== 'standard',
  };
}
