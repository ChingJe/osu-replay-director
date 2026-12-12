/**
 * Auto's mods as the Auto tab and the studio's picker edit them: what a click on a mod or a move
 * of the speed makes of them, and the settings a difficulty has under them. Pure.
 */

import {
  approachPreempt,
  approachRateOfPreempt,
  beatmapTempo,
  clockRate,
  lastObjectEnd,
  overallDifficultyOfWindow,
  processBeatmap,
} from '@ord/core';
import type { AppliedMod, Beatmap, ProcessedBeatmap } from '@ord/core';
import { AUTO_MOD_CONFLICTS, AUTO_SPEED_RANGES, normalizeAutoMods } from '../library/auto-mods.ts';
import type { AutoModAcronym } from '../library/auto-mods.ts';

/** The mods that change what a beatmap is processed to; the speed only changes the clock. */
function processingKey(mods: readonly AppliedMod[]): string {
  return mods
    .map((mod) => mod.acronym)
    .filter((acronym) => acronym !== 'DT' && acronym !== 'NC' && acronym !== 'HT')
    .sort()
    .join(',');
}

/** The processed beatmaps made so far, by beatmap and mods; a beatmap's entry goes with it. */
const processedBeatmaps = new WeakMap<Beatmap, Map<string, ProcessedBeatmap>>();

/**
 * `beatmap` processed for `mods`. Dragging the speed asks for the same beatmap over and over: the
 * speed does not change what it is processed to, so it is made once for the other mods.
 */
export function processedFor(beatmap: Beatmap, mods: readonly AppliedMod[]): ProcessedBeatmap {
  let made = processedBeatmaps.get(beatmap);
  if (made === undefined) {
    made = new Map();
    processedBeatmaps.set(beatmap, made);
  }
  const key = processingKey(mods);
  let processed = made.get(key);
  if (processed === undefined) {
    processed = processBeatmap(beatmap, { mods });
    made.set(key, processed);
  }
  return processed;
}

/** The settings a difficulty plays with under some mods, as the Auto tab compares them. */
export interface ModdedSettings {
  readonly cs: number;
  /** The approach rate the speed makes it look like (the preempt divided by the clock rate). */
  readonly ar: number;
  /** Likewise for the 300 hit window. */
  readonly od: number;
  readonly hp: number;
  readonly bpm: number | null;
  readonly lengthMs: number;
  readonly rate: number;
}

/** The settings of `beatmap` under `mods`: HR and EZ from core, the speed as it looks. */
export function moddedSettings(
  beatmap: Beatmap,
  mods: readonly AppliedMod[],
  base: { readonly bpm: number | null; readonly lengthMs: number },
): ModdedSettings {
  const difficulty = processedFor(beatmap, mods).difficulty;
  const rate = clockRate(mods);
  const window = 80 - 6 * difficulty.overallDifficulty;
  return {
    cs: difficulty.circleSize,
    ar: approachRateOfPreempt(approachPreempt(difficulty.approachRate) / rate),
    od: overallDifficultyOfWindow(window / rate),
    hp: difficulty.hpDrainRate,
    bpm: base.bpm === null ? null : Math.round(base.bpm * rate * 100) / 100,
    lengthMs: base.lengthMs / rate,
    rate,
  };
}

/** The speed mod among Auto's mods, with its speed and range; null without one. */
export function autoSpeed(
  mods: readonly AppliedMod[],
): { acronym: 'DT' | 'NC' | 'HT'; speed: number; min: number; max: number } | null {
  for (const mod of mods) {
    if (mod.acronym === 'DT' || mod.acronym === 'NC' || mod.acronym === 'HT') {
      const range = AUTO_SPEED_RANGES[mod.acronym];
      return { acronym: mod.acronym, speed: clockRate([mod]), min: range.min, max: range.max };
    }
  }
  return null;
}

/**
 * Auto's mods after a click on `acronym`: off when it was on; otherwise on, replacing the mods
 * it conflicts with (a speed mod keeps the speed of the one it replaces when that fits).
 */
export function toggleAutoMod(mods: readonly AppliedMod[], acronym: AutoModAcronym): AppliedMod[] {
  if (mods.some((mod) => mod.acronym === acronym)) {
    return normalizeAutoMods(mods.filter((mod) => mod.acronym !== acronym));
  }
  const group = AUTO_MOD_CONFLICTS.find((members) => members.includes(acronym)) ?? [];
  const replaced = mods.find((mod) => (group as readonly string[]).includes(mod.acronym));
  const kept = mods.filter((mod) => !(group as readonly string[]).includes(mod.acronym));
  const speed = replaced?.settings?.speed_change;
  const settings =
    (acronym === 'DT' || acronym === 'NC') && replaced?.acronym !== 'HT' && speed !== undefined
      ? { speed_change: speed }
      : undefined;
  return normalizeAutoMods([...kept, settings ? { acronym, settings } : { acronym }]);
}

/** Auto's mods with the speed mod's speed set to `speed` (clamped to its range). */
export function withAutoSpeed(mods: readonly AppliedMod[], speed: number): AppliedMod[] {
  return normalizeAutoMods(
    mods.map((mod) =>
      mod.acronym === 'DT' || mod.acronym === 'NC' || mod.acronym === 'HT'
        ? { acronym: mod.acronym, settings: { speed_change: speed } }
        : mod,
    ),
  );
}

/**
 * What the picker compares a beatmap with: its settings with no mods, its main tempo and the end
 * of its last object (the studio has no library entry to read the length from).
 */
export function pickerBaseOf(beatmap: Beatmap): {
  readonly cs: number;
  readonly ar: number;
  readonly od: number;
  readonly hp: number;
  readonly bpm: number | null;
  readonly lengthMs: number;
} {
  const processed = processedFor(beatmap, []);
  const { difficulty } = processed;
  const lengthMs = lastObjectEnd(processed.hitObjects);
  return {
    cs: difficulty.circleSize,
    ar: difficulty.approachRate,
    od: difficulty.overallDifficulty,
    hp: difficulty.hpDrainRate,
    bpm: beatmapTempo(beatmap.timingPoints, lengthMs).main,
    lengthMs,
  };
}
