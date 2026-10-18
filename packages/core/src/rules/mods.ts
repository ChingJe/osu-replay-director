/**
 * The supported mods: NoFail, Hidden and DoubleTime.
 *
 * Gameplay rules work in beatmap time, so DT needs no handling beyond the
 * clock rate used by the audio clock (adjustable, see `normalizeDtRate`), and
 * HD is purely visual. Inside the rules mods only matter for the score
 * multiplier, failing (NF) and the silver grades (HD).
 */

export const MODS = ['NF', 'HD', 'DT'] as const;
export type Mod = (typeof MODS)[number];

/** Score multiplier of each mod; the multiplier of a combination is the product. */
export const MOD_SCORE_MULTIPLIERS: Readonly<Record<Mod, number>> = {
  NF: 0.5,
  HD: 1.06,
  DT: 1.12,
};

/** Default rate at which beatmap time advances relative to real time with DT. */
export const DOUBLE_TIME_RATE = 1.5;

/**
 * The adjustable DT rate: 1.01 to 2.00 in steps of 0.01, as in osu!lazer.
 * The score multiplier of DT is 1.12 whatever the rate.
 */
export const DT_RATE_MIN = 1.01;
export const DT_RATE_MAX = 2.0;
export const DT_RATE_STEP = 0.01;

/**
 * A DT rate as it is used: clamped to `DT_RATE_MIN`..`DT_RATE_MAX` and
 * rounded to `DT_RATE_STEP`. Anything that is not a finite number gives the
 * default `DOUBLE_TIME_RATE`.
 */
export function normalizeDtRate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DOUBLE_TIME_RATE;
  const clamped = Math.min(DT_RATE_MAX, Math.max(DT_RATE_MIN, value));
  // Rounded in hundredths so that the result is the nearest double to n / 100.
  return Math.round(clamped * 100) / 100;
}

export function isMod(value: unknown): value is Mod {
  return typeof value === 'string' && (MODS as readonly string[]).includes(value);
}

/** The given mods without duplicates, in the canonical order NF, HD, DT. */
export function normalizeMods(mods: Iterable<Mod>): Mod[] {
  const selected = new Set<Mod>(mods);
  return MODS.filter((mod) => selected.has(mod));
}

/** Product of the score multipliers of the given mods (duplicates count once). */
export function modScoreMultiplier(mods: Iterable<Mod>): number {
  let multiplier = 1;
  for (const mod of normalizeMods(mods)) multiplier *= MOD_SCORE_MULTIPLIERS[mod];
  return multiplier;
}

/**
 * Speed of beatmap time relative to real time: the DT rate with DT
 * (normalised with `normalizeDtRate`, default 1.5), otherwise 1.
 */
export function modClockRate(mods: Iterable<Mod>, dtRate: number = DOUBLE_TIME_RATE): number {
  for (const mod of mods) if (mod === 'DT') return normalizeDtRate(dtRate);
  return 1;
}
