/**
 * Stable's mod bit flags and lazer's `APIMod` objects, converted to and from
 * `AppliedMod`.
 *
 * The conversions follow osu!lazer (`LegacyMods`, `OsuRuleset.ConvertFromLegacyMods`,
 * `Ruleset.ConvertToLegacyMods`, `APIMod`), MIT licence, Copyright (c) ppy
 * Pty Ltd <contact@ppy.sh>.
 */

import { normalizeMods } from '../rules/mods.ts';
import type { AppliedMod, ModSettingValue } from '../rules/mods.ts';

/** Stable's mod bits that osu!standard uses. */
export const LegacyMod = {
  NoFail: 1 << 0,
  Easy: 1 << 1,
  TouchDevice: 1 << 2,
  Hidden: 1 << 3,
  HardRock: 1 << 4,
  SuddenDeath: 1 << 5,
  DoubleTime: 1 << 6,
  Relax: 1 << 7,
  HalfTime: 1 << 8,
  /** Always set together with `DoubleTime`. */
  Nightcore: 1 << 9,
  Flashlight: 1 << 10,
  Autoplay: 1 << 11,
  SpunOut: 1 << 12,
  Autopilot: 1 << 13,
  /** Always set together with `SuddenDeath`. */
  Perfect: 1 << 14,
  /** Always set together with `Autoplay`. */
  Cinema: 1 << 22,
  TargetPractice: 1 << 23,
  ScoreV2: 1 << 29,
} as const;

/**
 * Each acronym, its bit and the mod whose bit it always sets as well, in the
 * order `modsFromLegacyBits` checks them: a mod comes before the mod it
 * implies, which is then left out (NC, not NC and DT).
 */
const LEGACY_ACRONYMS: readonly (readonly [acronym: string, bit: number, implies?: string])[] = [
  ['NC', LegacyMod.Nightcore, 'DT'],
  ['DT', LegacyMod.DoubleTime],
  ['PF', LegacyMod.Perfect, 'SD'],
  ['SD', LegacyMod.SuddenDeath],
  ['AP', LegacyMod.Autopilot],
  ['CN', LegacyMod.Cinema, 'AT'],
  ['AT', LegacyMod.Autoplay],
  ['EZ', LegacyMod.Easy],
  ['FL', LegacyMod.Flashlight],
  ['HT', LegacyMod.HalfTime],
  ['HR', LegacyMod.HardRock],
  ['HD', LegacyMod.Hidden],
  ['NF', LegacyMod.NoFail],
  ['RX', LegacyMod.Relax],
  ['SO', LegacyMod.SpunOut],
  ['TP', LegacyMod.TargetPractice],
  ['TD', LegacyMod.TouchDevice],
  ['SV2', LegacyMod.ScoreV2],
];

/** Lazer mods that stable writes as one of its own (Daycore is a Half Time). */
const LEGACY_ALIASES: ReadonlyMap<string, string> = new Map([['DC', 'HT']]);

/**
 * The mods of stable's bit flags, normalised: NC instead of DT with NC, PF
 * instead of SD with PF, CN instead of AT with CN. Bits of other game modes
 * (mania's keys, Random, Mirror and the like) are ignored.
 */
export function modsFromLegacyBits(bits: number): AppliedMod[] {
  const mods: AppliedMod[] = [];
  const implied = new Set<string>();
  for (const [acronym, bit, implies] of LEGACY_ACRONYMS) {
    if ((bits & bit) === 0 || implied.has(acronym)) continue;
    mods.push({ acronym });
    if (implies) implied.add(implies);
  }
  return normalizeMods(mods);
}

/** The bits stable writes for `acronym` (upper case): its own and its implied mod's. */
function legacyBitsOf(acronym: string): number {
  const entry = LEGACY_ACRONYMS.find(([name]) => name === acronym);
  if (!entry) {
    const alias = LEGACY_ALIASES.get(acronym);
    return alias ? legacyBitsOf(alias) : 0;
  }
  const [, bit, implies] = entry;
  return implies ? bit | legacyBitsOf(implies) : bit;
}

/**
 * Stable's bit flags for `mods`, as lazer writes them into a replay: NC
 * sets DT's bit too, PF SD's and CN AT's. Mods stable does not have add
 * nothing.
 *
 * @internal Only the tests write replays so far.
 */
export function legacyBitsFromMods(mods: Iterable<AppliedMod>): number {
  let bits = 0;
  for (const mod of mods) bits |= legacyBitsOf(mod.acronym.toUpperCase());
  return bits;
}

/** A setting value lazer may store; anything else is dropped. */
function isSettingValue(value: unknown): value is ModSettingValue {
  return (
    (typeof value === 'number' && Number.isFinite(value)) ||
    typeof value === 'boolean' ||
    typeof value === 'string'
  );
}

/**
 * The mods of lazer's `APIMod` list (`{ acronym, settings? }`), normalised.
 * Entries without an acronym and settings that are not a number, boolean or
 * string are dropped.
 */
export function modsFromApiMods(apiMods: unknown): AppliedMod[] {
  if (!Array.isArray(apiMods)) return [];
  const mods: AppliedMod[] = [];
  for (const entry of apiMods as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { acronym, settings } = entry as { acronym?: unknown; settings?: unknown };
    if (typeof acronym !== 'string' || acronym === '') continue;
    const kept: Record<string, ModSettingValue> = {};
    if (typeof settings === 'object' && settings !== null) {
      for (const [name, value] of Object.entries(settings)) {
        if (isSettingValue(value)) kept[name] = value;
      }
    }
    mods.push(Object.keys(kept).length > 0 ? { acronym, settings: kept } : { acronym });
  }
  return normalizeMods(mods);
}
