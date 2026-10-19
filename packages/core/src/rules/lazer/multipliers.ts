/**
 * Lazer's score multipliers of mods. The table changed with score version
 * 30000017: replays recorded before it are scored with the first table.
 *
 * Ported from osu!lazer's `OsuScoreMultiplierCalculatorV1`,
 * `OsuScoreMultiplierCalculatorV2`, `ScoreMultiplierCalculator` and
 * `OsuRuleset.CreateScoreMultiplierCalculator` (Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>, MIT Licence).
 */

import type { BeatmapDifficulty } from '../../beatmap/types.ts';

/** The settings a multiplier may compare with. */
type Settings = Pick<
  BeatmapDifficulty,
  'circleSize' | 'approachRate' | 'overallDifficulty' | 'hpDrainRate'
>;
import { clockRate } from '../mods.ts';
import type { AppliedMod, ModSettingValue } from '../mods.ts';

/** The score version that marks scores of the second (rebalanced) table. */
export const REBALANCED_MULTIPLIERS_VERSION = 30000017;

/** What a multiplier may depend on besides the mod. */
interface MultiplierContext {
  /** The beatmap's settings before any mod (Difficulty Adjust compares with them). */
  readonly difficulty: Readonly<Settings>;
}

type Multiplier = number | ((mod: AppliedMod, context: MultiplierContext) => number);

function numberSetting(mod: AppliedMod, name: string, fallback: number): number {
  const value: ModSettingValue | undefined = mod.settings?.[name];
  return typeof value === 'number' ? value : fallback;
}

function booleanSetting(mod: AppliedMod, name: string, fallback: boolean): boolean {
  const value: ModSettingValue | undefined = mod.settings?.[name];
  return typeof value === 'boolean' ? value : fallback;
}

/** The mod's own speed (see `clockRate`). */
function speedOf(mod: AppliedMod): number {
  return clockRate([mod]);
}

/** Lazer only writes settings that differ from their defaults. */
function usesDefaults(mod: AppliedMod): boolean {
  return mod.settings === undefined || Object.keys(mod.settings).length === 0;
}

// ------------------------------------------------------------------ first table

function rateMultiplierV1(speed: number): number {
  const value = Math.trunc(speed * 10) / 10 - 1;
  return speed >= 1 ? 1 + value / 5 : 0.6 + value;
}

const V1_MULTIPLIERS: ReadonlyMap<string, Multiplier> = new Map<string, Multiplier>([
  ['EZ', 0.5],
  ['NF', 0.5],
  ['HT', (mod) => rateMultiplierV1(speedOf(mod))],
  ['DC', (mod) => rateMultiplierV1(speedOf(mod))],
  ['HR', (mod) => (usesDefaults(mod) ? 1.06 : 1)],
  ['DT', (mod) => rateMultiplierV1(speedOf(mod))],
  ['NC', (mod) => rateMultiplierV1(speedOf(mod))],
  ['HD', (mod) => (usesDefaults(mod) ? 1.06 : 1)],
  ['FL', (mod) => (usesDefaults(mod) ? 1.12 : 1)],
  ['BL', (mod) => (usesDefaults(mod) ? 1.12 : 1)],
  ['TP', 0.1],
  ['DA', 0.5],
  ['CL', 0.96],
  ['RX', 0.1],
  ['AP', 0.1],
  ['SO', 0.9],
  ['WU', 0.5],
  ['WD', 0.5],
  ['MG', 0.5],
  ['AS', 0.5],
  ['SY', 0.8],
]);

// ----------------------------------------------------------------- second table

function halfTimeMultiplier(speed: number): number {
  return (Math.trunc(speed * 20) / 20) * 1.4 - 0.5;
}

function doubleTimeMultiplier(speed: number): number {
  const value = Math.trunc(speed * 10) / 10;
  const penalty = value !== 1.5 && value !== 1.0 ? 0.01 : 0;
  return (value - 1) * 0.46 + 1 - penalty;
}

function hiddenMultiplier(mod: AppliedMod, otherModsProvideTimingInfo: boolean): number {
  let value = 1.04;
  if (booleanSetting(mod, 'only_fade_approach_circles', false)) value -= 0.02;
  if (otherModsProvideTimingInfo) value -= 0.02;
  return value;
}

function flashlightMultiplier(mod: AppliedMod): number {
  const size = Math.fround(numberSetting(mod, 'size_multiplier', 1));
  const value = Math.max(1.02, Math.min(1.2, 1.2 - 0.2 * (size - 1)));
  return booleanSetting(mod, 'combo_based_size', true) ? value : 1 + (value - 1) / 5;
}

function deflateMultiplier(mod: AppliedMod): number {
  return 1 - Math.max(0, 0.02 * (Math.fround(numberSetting(mod, 'start_scale', 2)) - 2));
}

function timeRampMultiplier(mod: AppliedMod, initial: number, final: number): number {
  const a = numberSetting(mod, 'initial_rate', initial);
  const b = numberSetting(mod, 'final_rate', final);
  const multiplier = (speed: number): number =>
    speed < 1 ? halfTimeMultiplier(speed) : doubleTimeMultiplier(speed);
  return 0.8 * multiplier(Math.min(a, b)) + 0.2 * multiplier(Math.max(a, b));
}

const DIFFICULTY_ADJUST_SETTINGS: readonly (readonly [string, keyof Settings])[] = [
  ['circle_size', 'circleSize'],
  ['drain_rate', 'hpDrainRate'],
  ['overall_difficulty', 'overallDifficulty'],
  ['approach_rate', 'approachRate'],
];

function difficultyAdjustMultiplier(mod: AppliedMod, context: MultiplierContext): number {
  let multiplier = 1;
  for (const [name, key] of DIFFICULTY_ADJUST_SETTINGS) {
    const original = Math.fround(context.difficulty[key]);
    const value = mod.settings?.[name];
    const selected = typeof value === 'number' ? Math.fround(value) : original;
    multiplier *= Math.max(0.1, 1 - Math.abs(selected - original) * 0.5);
  }
  return Math.max(0.1, multiplier);
}

const BLINDS_MULTIPLIER = 1.24;

const V2_COMBINATIONS: readonly (readonly [readonly [string, string], Multiplier2])[] = [
  [['HD', 'BL'], () => BLINDS_MULTIPLIER],
  [['HD', 'WG'], (hidden) => hiddenMultiplier(hidden, true)],
  [['HD', 'GR'], (hidden) => hiddenMultiplier(hidden, true)],
  [['HD', 'DF'], (hidden, deflate) => hiddenMultiplier(hidden, true) * deflateMultiplier(deflate)],
  [['HD', 'RP'], (hidden) => hiddenMultiplier(hidden, true)],
  [['HD', 'DP'], (hidden) => hiddenMultiplier(hidden, true)],
  [['TC', 'BL'], () => BLINDS_MULTIPLIER],
  [['FL', 'FR'], (flashlight) => 1 + (flashlightMultiplier(flashlight) - 1) / 2],
];
type Multiplier2 = (first: AppliedMod, second: AppliedMod) => number;

const V2_MULTIPLIERS: ReadonlyMap<string, Multiplier> = new Map<string, Multiplier>([
  ['EZ', (mod) => Math.max(0.4, 0.8 - Math.max(0, 0.1 * (numberSetting(mod, 'retries', 2) - 2)))],
  ['NF', 0.5],
  ['HT', (mod) => halfTimeMultiplier(speedOf(mod))],
  ['DC', (mod) => halfTimeMultiplier(speedOf(mod))],
  ['HR', 1.09],
  ['DT', (mod) => doubleTimeMultiplier(speedOf(mod))],
  ['NC', (mod) => doubleTimeMultiplier(speedOf(mod))],
  ['HD', (mod) => hiddenMultiplier(mod, false)],
  ['TC', 1.02],
  ['FL', flashlightMultiplier],
  ['BL', BLINDS_MULTIPLIER],
  ['TP', 0.01],
  ['DA', difficultyAdjustMultiplier],
  ['CL', (mod) => (booleanSetting(mod, 'classic_note_lock', true) ? 0.985 : 0.96)],
  ['RD', 0.7],
  ['RX', 0.1],
  ['AP', 0.1],
  ['SO', 0.95],
  ['DF', deflateMultiplier],
  ['WU', (mod) => timeRampMultiplier(mod, 1, 1.5)],
  ['WD', (mod) => timeRampMultiplier(mod, 1, 0.75)],
  ['AD', 0.7],
  ['MG', (mod) => 0.7 - Math.fround(numberSetting(mod, 'attraction_strength', 0.5)) * 0.6],
  ['AS', 0.1],
  ['SY', 0.99],
]);

function apply(multiplier: Multiplier, mod: AppliedMod, context: MultiplierContext): number {
  return typeof multiplier === 'number' ? multiplier : multiplier(mod, context);
}

/**
 * The score multiplier of `mods` (normalised) from the first table, or the
 * second (`rebalanced`): the product of each mod's multiplier, with the
 * second table's combinations taken first. Mods without one count as 1.
 */
export function lazerScoreMultiplier(
  mods: readonly AppliedMod[],
  rebalanced: boolean,
  difficulty: Readonly<Settings>,
): number {
  const context: MultiplierContext = { difficulty };
  const v2 = rebalanced;
  const remaining = new Map(mods.map((mod) => [mod.acronym, mod]));
  let result = 1;
  if (v2 && remaining.size > 1) {
    for (const [[a, b], multiplier] of V2_COMBINATIONS) {
      const first = remaining.get(a);
      const second = remaining.get(b);
      if (first === undefined || second === undefined) continue;
      result *= multiplier(first, second);
      remaining.delete(a);
      remaining.delete(b);
    }
  }
  const table = v2 ? V2_MULTIPLIERS : V1_MULTIPLIERS;
  for (const mod of remaining.values()) {
    const multiplier = table.get(mod.acronym);
    if (multiplier !== undefined) result *= apply(multiplier, mod, context);
  }
  return result;
}
