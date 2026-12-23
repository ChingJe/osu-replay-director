/**
 * Mods as the rest of the core sees them: a list of `AppliedMod`, each an
 * acronym with optional settings. Mods from stable replays (bit flags) and
 * from lazer (`APIMod`) both convert to this form.
 *
 * This module only knows what is common to every rule set: identity, order,
 * the clock rate and the music's pitch. What a mod does to the beatmap is
 * applied by `processBeatmap`; what it does to judging, scoring and failing
 * belongs to the rule set.
 */

/** Value of one mod setting, as lazer stores it. */
export type ModSettingValue = number | boolean | string;

/** Whether `value` is a setting value lazer may store: a finite number, a boolean or a string. */
export function isSettingValue(value: unknown): value is ModSettingValue {
  return (
    (typeof value === 'number' && Number.isFinite(value)) ||
    typeof value === 'boolean' ||
    typeof value === 'string'
  );
}

/** An active mod. */
export interface AppliedMod {
  /**
   * Acronym as osu! shows it: `'HD'`, `'HR'`, `'DT'`, `'NC'`, `'HT'`, `'NF'`,
   * ... Acronyms are compared without regard to case, and `normalizeMods`
   * writes them in upper case.
   */
  readonly acronym: string;
  /**
   * The mod's settings under lazer's names, e.g. `speed_change` for DT, NC,
   * HT and DC. Missing settings take their defaults.
   */
  readonly settings?: Readonly<Record<string, ModSettingValue>>;
}

/**
 * Canonical order of mods: stable's bit order for the mods stable has, then
 * any other acronym alphabetically.
 */
const MOD_ORDER: readonly string[] = [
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
  'AT',
  'SO',
  'AP',
  'PF',
  'CN',
  'TP',
  'SV2',
];

/** The known acronyms of three letters (`SV2`), which a run of acronyms is read against. */
export const THREE_LETTER_MODS: readonly string[] = MOD_ORDER.filter(
  (acronym) => acronym.length === 3,
);

function orderOf(acronym: string): number {
  const index = MOD_ORDER.indexOf(acronym);
  return index < 0 ? MOD_ORDER.length : index;
}

/** An acronym in the form `normalizeMods` writes it. */
function canonicalAcronym(acronym: string): string {
  return acronym.toUpperCase();
}

/**
 * The given mods without duplicates (the first of an acronym wins), with
 * upper-case acronyms, in canonical order. The result is a new array of new
 * objects.
 */
export function normalizeMods(mods: Iterable<AppliedMod>): AppliedMod[] {
  const byAcronym = new Map<string, AppliedMod>();
  for (const mod of mods) {
    const acronym = canonicalAcronym(mod.acronym);
    if (byAcronym.has(acronym)) continue;
    byAcronym.set(acronym, mod.settings ? { acronym, settings: { ...mod.settings } } : { acronym });
  }
  return [...byAcronym.values()].sort(
    (a, b) =>
      orderOf(a.acronym) - orderOf(b.acronym) ||
      (a.acronym < b.acronym ? -1 : a.acronym > b.acronym ? 1 : 0),
  );
}

/** The order players write mods in (`HDDTHR`). */
const WRITTEN_ORDER: readonly string[] = [
  'NM',
  'EZ',
  'HD',
  'DT',
  'NC',
  'HT',
  'DC',
  'HR',
  'FL',
  'NF',
  'SO',
  'SD',
  'PF',
];

/**
 * `mods` in the order players write them, for what a person reads; the mods that order does not
 * name follow in canonical order, one of three letters (`SV2`) last, so that a run of acronyms can
 * be cut every two letters. `labelOf` gives an item's acronym, a rate after it or not
 * (`DT(1.3x)`). What is stored, sent or looked up by keeps the canonical order.
 */
export function inWrittenOrder<T>(mods: Iterable<T>, labelOf: (mod: T) => string): T[] {
  const placeOf = (mod: T): number => {
    const acronym = canonicalAcronym(labelOf(mod).split('(')[0]!);
    const at = WRITTEN_ORDER.indexOf(acronym);
    if (acronym.length > 2) return Infinity;
    return at < 0 ? WRITTEN_ORDER.length + orderOf(acronym) : at;
  };
  return [...mods]
    .map((mod) => ({ mod, place: placeOf(mod) }))
    .sort((a, b) => (a.place === b.place ? 0 : a.place - b.place))
    .map(({ mod }) => mod);
}

/** Acronyms (`DT`, `DT(1.3x)`) in the order players write them ({@link inWrittenOrder}). */
export function acronymsInWrittenOrder<T extends string>(acronyms: Iterable<T>): T[] {
  return inWrittenOrder(acronyms, (acronym) => acronym);
}

/** Whether `acronym` is among `mods`, in any case. */
export function hasMod(mods: Iterable<AppliedMod>, acronym: string): boolean {
  const wanted = canonicalAcronym(acronym);
  for (const mod of mods) if (canonicalAcronym(mod.acronym) === wanted) return true;
  return false;
}

/**
 * Whether `mods` turn the SS and S grades silver (XH and SH): Hidden or Flashlight, in both
 * stable and lazer (lazer's `ModHidden.AdjustRank` and `ModFlashlight.AdjustRank`).
 */
export function hasSilverGrades(mods: Iterable<AppliedMod>): boolean {
  return hasMod(mods, 'HD') || hasMod(mods, 'FL');
}

/** Default rate at which beatmap time advances relative to real time with DT or NC. */
export const DOUBLE_TIME_RATE = 1.5;
/** Default rate with HT or DC. */
export const HALF_TIME_RATE = 0.75;

/**
 * Range of the adjustable `speed_change`, in steps of 0.01 as in osu!lazer:
 * 1.01 to 2.00 for DT and NC, 0.50 to 0.99 for HT and DC.
 */
export const DT_RATE_MIN = 1.01;
export const DT_RATE_MAX = 2.0;
export const HT_RATE_MIN = 0.5;
export const HT_RATE_MAX = 0.99;

interface SpeedRange {
  readonly min: number;
  readonly max: number;
  readonly fallback: number;
}

const FASTER: SpeedRange = { min: DT_RATE_MIN, max: DT_RATE_MAX, fallback: DOUBLE_TIME_RATE };
const SLOWER: SpeedRange = { min: HT_RATE_MIN, max: HT_RATE_MAX, fallback: HALF_TIME_RATE };

const SPEED_MODS: ReadonlyMap<string, SpeedRange> = new Map([
  ['DT', FASTER],
  ['NC', FASTER],
  ['HT', SLOWER],
  ['DC', SLOWER],
]);

/**
 * A `speed_change` as it is used: clamped to the mod's range and rounded to
 * a step of 0.01. Anything that is not a finite number gives the default.
 */
function normalizeSpeedChange(value: ModSettingValue | undefined, range: SpeedRange): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return range.fallback;
  const clamped = Math.min(range.max, Math.max(range.min, value));
  // Rounded in hundredths so that the result is the nearest double to n / 100.
  return Math.round(clamped * 100) / 100;
}

/**
 * Speed of beatmap time relative to real time. The first speed mod decides:
 * DT and NC run at 1.5 and HT and DC at 0.75 unless their `speed_change`
 * setting says otherwise (clamped to the mod's range, rounded to 0.01).
 * Without a speed mod it is 1.
 */
export function clockRate(mods: Iterable<AppliedMod>): number {
  for (const mod of mods) {
    const range = SPEED_MODS.get(canonicalAcronym(mod.acronym));
    if (range) return normalizeSpeedChange(mod.settings?.speed_change, range);
  }
  return 1;
}

/**
 * The clock rate the speed mod `clockRate` goes by has when it is not set to a rate of its own:
 * 1.5 for DT and NC, 0.75 for HT and DC, and 1 without a speed mod. `clockRate` equals it exactly
 * when the play runs at the speed its mod is known by.
 */
export function normalClockRate(mods: Iterable<AppliedMod>): number {
  for (const mod of mods) {
    const range = SPEED_MODS.get(canonicalAcronym(mod.acronym));
    if (range) return range.fallback;
  }
  return 1;
}

/**
 * The factor the speed mods among `mods` apply to the music's frequencies
 * (1 = pitch kept). The music's rate is their clock rate (`clockRate`); a
 * viewer's own playback speed changes the tempo only, so watching slowed
 * down or sped up keeps this pitch.
 *
 * As in osu!lazer (MIT, https://github.com/ppy/osu, `osu.Game/Rulesets/Mods`),
 * which matches stable for the mods stable has:
 *
 * - Double Time and Half Time change the tempo and keep the pitch, unless
 *   lazer's "Adjust pitch" setting (`adjust_pitch`) is on; then the pitch
 *   follows the speed (`ModDoubleTime`, `ModHalfTime`, `RateAdjustModHelper`).
 * - Nightcore and Daycore raise or lower the pitch by their default speed,
 *   1.5 and 0.75, whatever speed they are set to; a speed other than the
 *   default changes the tempo on top (`ModNightcore`, `ModDaycore`).
 *
 * Hit sounds are not affected by any of them: lazer applies the speed mods
 * to the track only (its sample adjustments reach storyboard samples alone).
 */
export function musicPitch(mods: Iterable<AppliedMod>): number {
  // The first speed mod decides, as it decides the clock rate.
  for (const mod of mods) {
    const acronym = canonicalAcronym(mod.acronym);
    const range = SPEED_MODS.get(acronym);
    if (!range) continue;
    if (acronym === 'NC' || acronym === 'DC') return range.fallback;
    return booleanSetting(mod, 'adjust_pitch', false)
      ? normalizeSpeedChange(mod.settings?.speed_change, range)
      : 1;
  }
  return 1;
}

/**
 * A mod as a text writes it: its acronym, as osu! writes it, and for a speed mod set to a rate
 * other than its default the rate after it, `DT(1.3x)`. The default rate is not written: `DT` is
 * 1.5x, `HT` 0.75x, as every player knows them.
 */
export function modLabel(mod: AppliedMod): string {
  const acronym = canonicalAcronym(mod.acronym);
  const range = SPEED_MODS.get(acronym);
  if (!range || mod.settings?.speed_change === undefined) return acronym;
  const rate = normalizeSpeedChange(mod.settings.speed_change, range);
  return rate === range.fallback ? acronym : `${acronym}(${rate}x)`;
}

/**
 * The acronyms (upper case) of the mods among `mods` that are set to a rate other than their
 * default (`DT(1.3x)`): what a list that writes only the acronym cannot tell, so that a skin's
 * icon, which cannot tell it either, is not drawn for them.
 */
export function changedRateAcronyms(mods: readonly AppliedMod[]): string[] {
  return mods
    .filter((mod) => modLabel(mod) !== canonicalAcronym(mod.acronym))
    .map((mod) => canonicalAcronym(mod.acronym));
}

/** The clock rate of `mods` when their speed mod is set to one other than its default; null otherwise. */
export function changedRate(mods: readonly AppliedMod[]): number | null {
  const rate = clockRate(mods);
  return rate === normalClockRate(mods) ? null : rate;
}

/** The mod `acronym` among `mods` (in any case), or undefined. */
export function findMod(mods: Iterable<AppliedMod>, acronym: string): AppliedMod | undefined {
  const wanted = canonicalAcronym(acronym);
  for (const mod of mods) if (canonicalAcronym(mod.acronym) === wanted) return mod;
  return undefined;
}

/**
 * The value of setting `name` of the mod `acronym` among `mods` (in any
 * case), or undefined when the mod is absent or the setting is not given
 * (it then takes its default).
 */
export function modSetting(
  mods: Iterable<AppliedMod>,
  acronym: string,
  name: string,
): ModSettingValue | undefined {
  return findMod(mods, acronym)?.settings?.[name];
}

/**
 * The number setting `name` of `mod`, or `fallback` (its default) when the
 * mod is absent or does not give it: lazer writes only the settings that
 * differ from their defaults.
 */
export function numberSetting(mod: AppliedMod | undefined, name: string, fallback: number): number {
  const value = mod?.settings?.[name];
  return typeof value === 'number' ? value : fallback;
}

/** The boolean setting `name` of `mod`, or `fallback` (its default); see `numberSetting`. */
export function booleanSetting(
  mod: AppliedMod | undefined,
  name: string,
  fallback: boolean,
): boolean {
  const value = mod?.settings?.[name];
  return typeof value === 'boolean' ? value : fallback;
}

/** The four difficulty settings. */
export type DifficultySetting = 'circleSize' | 'approachRate' | 'overallDifficulty' | 'hpDrainRate';

/**
 * Lazer's Difficulty Adjust settings and the difficulty settings they set,
 * in the order of lazer's score multiplier (CS, HP, OD, AR).
 */
export const DIFFICULTY_ADJUST_SETTINGS: readonly (readonly [string, DifficultySetting])[] = [
  ['circle_size', 'circleSize'],
  ['drain_rate', 'hpDrainRate'],
  ['overall_difficulty', 'overallDifficulty'],
  ['approach_rate', 'approachRate'],
];

/** The highest value lazer's Difficulty Adjust keeps (that of `extended_limits`). */
const DIFFICULTY_ADJUST_MAX = 11;
/** The lowest approach rate it keeps; the other settings go down to 0. */
const DIFFICULTY_ADJUST_MIN_APPROACH_RATE = -10;

/**
 * The value Difficulty Adjust (`mod`) gives the difficulty setting `key`
 * through its setting `name`, in single precision, or undefined when it
 * does not set it. Lazer's `DifficultyBindable` widens its range to hold
 * a value it reads, up to the extended limits whether or not
 * `extended_limits` is on (only the settings screen keeps 0 to 10 without
 * it): so a value is clamped to 0 to 11, the approach rate to -10 to 11.
 */
export function difficultyAdjustValue(
  mod: AppliedMod | undefined,
  name: string,
  key: DifficultySetting,
): number | undefined {
  const value = mod?.settings?.[name];
  if (typeof value !== 'number' || Number.isNaN(value)) return undefined;
  const min = key === 'approachRate' ? DIFFICULTY_ADJUST_MIN_APPROACH_RATE : 0;
  return Math.fround(Math.min(DIFFICULTY_ADJUST_MAX, Math.max(min, value)));
}

/**
 * The mods shown for a play: their acronyms, with the rate of a speed mod set to one of its own
 * (see `modLabel`); Classic (`CL`), which only marks a stable replay, left out; `NM` when nothing
 * else is left; in the order players write them. With `rates: false` a speed mod is its plain acronym, whatever its rate.
 */
export function modAcronyms(
  mods: readonly AppliedMod[],
  options: { readonly rates?: boolean } = {},
): string[] {
  const label =
    options.rates === false ? (mod: AppliedMod) => canonicalAcronym(mod.acronym) : modLabel;
  const labels = inWrittenOrder(mods, (mod) => mod.acronym)
    .filter((mod) => canonicalAcronym(mod.acronym) !== 'CL')
    .map(label);
  return labels.length > 0 ? labels : ['NM'];
}

/** The mods as file names and text tokens show them: `modAcronyms` run together (`HDDT(1.3x)`, `NM`). */
export function modsToken(mods: readonly AppliedMod[]): string {
  return modAcronyms(mods).join('');
}
