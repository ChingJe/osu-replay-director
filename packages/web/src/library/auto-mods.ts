/**
 * The mods Auto can play with, as the library's Auto tab offers them and the prefs store them:
 * which acronyms, which cannot be combined, and the speed of DT, NC and HT. Pure.
 */

import {
  DOUBLE_TIME_RATE,
  DT_RATE_MAX,
  DT_RATE_MIN,
  HALF_TIME_RATE,
  HT_RATE_MAX,
  HT_RATE_MIN,
  normalizeMods,
} from '@ord/core';
import type { AppliedMod } from '@ord/core';

/** The mods Auto offers, in the Auto tab's order. */
export const AUTO_MOD_ACRONYMS = ['EZ', 'HT', 'NF', 'HR', 'HD', 'DT', 'NC', 'FL'] as const;
export type AutoModAcronym = (typeof AUTO_MOD_ACRONYMS)[number];

/** Groups of mods of which at most one can be on: EZ or HR; one of DT, NC and HT. */
export const AUTO_MOD_CONFLICTS: readonly (readonly AutoModAcronym[])[] = Object.freeze([
  Object.freeze(['EZ', 'HR'] as const),
  Object.freeze(['DT', 'NC', 'HT'] as const),
]);

/**
 * The speed (`speed_change`, the clock rate) each speed mod allows, in steps of 0.01, and its
 * default: 1.01–2.00 (1.5) for DT and NC, 0.50–0.99 (0.75) for HT, as in osu!lazer.
 */
export const AUTO_SPEED_RANGES: Readonly<
  Record<'DT' | 'NC' | 'HT', { min: number; max: number; default: number }>
> = Object.freeze({
  DT: Object.freeze({ min: DT_RATE_MIN, max: DT_RATE_MAX, default: DOUBLE_TIME_RATE }),
  NC: Object.freeze({ min: DT_RATE_MIN, max: DT_RATE_MAX, default: DOUBLE_TIME_RATE }),
  HT: Object.freeze({ min: HT_RATE_MIN, max: HT_RATE_MAX, default: HALF_TIME_RATE }),
});

function isAutoAcronym(value: unknown): value is AutoModAcronym {
  return (AUTO_MOD_ACRONYMS as readonly unknown[]).includes(value);
}

/**
 * Auto's mods from stored (untrusted) data, in core's canonical order: only the acronyms of
 * {@link AUTO_MOD_ACRONYMS} (exact upper case), each once; of a conflicting group the first
 * one listed is kept. A speed mod keeps `speed_change` when it is a finite number (clamped to
 * its range and rounded to 0.01; left out when it equals the default); every other setting is
 * dropped. Anything that is not an array gives no mods.
 */
export function normalizeAutoMods(value: unknown): AppliedMod[] {
  if (!Array.isArray(value)) return [];
  const kept: AppliedMod[] = [];
  const taken = new Set<AutoModAcronym>();
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const { acronym, settings } = item as { acronym?: unknown; settings?: unknown };
    if (!isAutoAcronym(acronym) || taken.has(acronym)) continue;
    const group = AUTO_MOD_CONFLICTS.find((members) => members.includes(acronym));
    if (group?.some((member) => taken.has(member))) continue;
    taken.add(acronym);
    const range =
      acronym === 'DT' || acronym === 'NC' || acronym === 'HT' ? AUTO_SPEED_RANGES[acronym] : null;
    const speed =
      range !== null && typeof settings === 'object' && settings !== null
        ? (settings as Record<string, unknown>).speed_change
        : undefined;
    if (range === null || typeof speed !== 'number' || !Number.isFinite(speed)) {
      kept.push({ acronym });
      continue;
    }
    const rounded = Math.round(Math.min(range.max, Math.max(range.min, speed)) * 100) / 100;
    kept.push(
      rounded === range.default ? { acronym } : { acronym, settings: { speed_change: rounded } },
    );
  }
  return normalizeMods(kept);
}
