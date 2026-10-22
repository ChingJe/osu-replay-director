/**
 * What the detail panel shows of a difficulty beyond the library's list: its object counts,
 * BPM range and max combo, read from the parsed `.osu` of the selected difficulty only; and
 * for the Auto tab, the mods Auto plays with and the settings they give. Pure.
 */

import { approachPreempt, clockRate, processBeatmap } from '@ord/core';
import type { AppliedMod, Beatmap } from '@ord/core';
import { AUTO_MOD_CONFLICTS, AUTO_SPEED_RANGES, normalizeAutoMods } from '../play/auto-mods.ts';
import type { AutoModAcronym } from '../play/auto-mods.ts';

export interface DifficultyStats {
  readonly circles: number;
  readonly sliders: number;
  readonly spinners: number;
  /** The slowest and fastest tempo between the first and the last object, BPM. */
  readonly bpmMin: number | null;
  readonly bpmMax: number | null;
  /** The tempo that lasts longest there (as lazer's `GetMostCommonBeatLength`). */
  readonly bpmMain: number | null;
  readonly maxCombo: number;
}

/** The BPM of a beat length (ms per beat), rounded to two decimals. */
function bpmOf(beatLength: number): number {
  return Math.round((60_000 / beatLength) * 100) / 100;
}

/** The counts, tempos and max combo of a parsed difficulty (with no mods). */
export function difficultyStats(beatmap: Beatmap): DifficultyStats {
  let circles = 0;
  let sliders = 0;
  let spinners = 0;
  for (const object of beatmap.hitObjects) {
    if (object.kind === 'circle') circles++;
    else if (object.kind === 'slider') sliders++;
    else spinners++;
  }
  const processed = processBeatmap(beatmap, { mods: [] });
  const last = processed.hitObjects.reduce((time, object) => Math.max(time, object.endTime), 0);
  const red = beatmap.timingPoints
    .filter((point) => point.uninherited && point.beatLength > 0)
    .sort((a, b) => a.time - b.time);
  // As lazer's GetMostCommonBeatLength: each red line lasts until the next one (the first from
  // time 0, the last until the end of the last object); lines after that end count for nothing.
  const durations = new Map<number, number>();
  let bpmMin: number | null = null;
  let bpmMax: number | null = null;
  red.forEach((point, i) => {
    if (i > 0 && point.time > last) return;
    const from = i === 0 ? 0 : point.time;
    const to = i + 1 < red.length ? red[i + 1]!.time : last;
    const beatLength = Math.round(point.beatLength * 1000) / 1000;
    durations.set(beatLength, (durations.get(beatLength) ?? 0) + Math.max(0, to - from));
    const bpm = bpmOf(point.beatLength);
    bpmMin = bpmMin === null ? bpm : Math.min(bpmMin, bpm);
    bpmMax = bpmMax === null ? bpm : Math.max(bpmMax, bpm);
  });
  let main: number | null = null;
  let longest = -1;
  for (const [beatLength, length] of durations) {
    if (length > longest) {
      longest = length;
      main = beatLength;
    }
  }
  return {
    circles,
    sliders,
    spinners,
    bpmMin,
    bpmMax,
    bpmMain: main === null ? null : bpmOf(main),
    maxCombo: processed.maxCombo,
  };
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

/** The approach rate whose preempt is `preempt` ms (1800 at 0, 1200 at 5, 450 at 10). */
function approachRateOf(preempt: number): number {
  return preempt > 1200 ? (1800 - preempt) / 120 : 5 + (1200 - preempt) / 150;
}

/** The overall difficulty whose 300 window is `window` ms (80 at 0, 50 at 5, 20 at 10). */
function overallDifficultyOf(window: number): number {
  return (80 - window) / 6;
}

/** The settings of `beatmap` under `mods`: HR and EZ from core, the speed as it looks. */
export function moddedSettings(
  beatmap: Beatmap,
  mods: readonly AppliedMod[],
  base: { readonly bpm: number | null; readonly lengthMs: number },
): ModdedSettings {
  const difficulty = processBeatmap(beatmap, { mods }).difficulty;
  const rate = clockRate(mods);
  const window = 80 - 6 * difficulty.overallDifficulty;
  return {
    cs: difficulty.circleSize,
    ar: approachRateOf(approachPreempt(difficulty.approachRate) / rate),
    od: overallDifficultyOf(window / rate),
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

/** `+HDDT 1.50×`, or '' for no mods: how the Auto button names what it plays. */
export function autoModsLabel(mods: readonly AppliedMod[]): string {
  if (mods.length === 0) return '';
  const speed = autoSpeed(mods);
  const acronyms = mods.map((mod) => mod.acronym).join('');
  return speed === null ? `+${acronyms}` : `+${acronyms} ${speed.speed.toFixed(2)}×`;
}
