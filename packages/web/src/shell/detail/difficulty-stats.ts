/**
 * What the detail panel shows of a difficulty beyond the library's list: its object counts,
 * BPM range and max combo, read from the parsed `.osu` of the selected difficulty only. Pure.
 */

import { beatmapTempo, lastObjectEnd, processBeatmap } from '@ord/core';
import type { AppliedMod, Beatmap } from '@ord/core';
import { autoModsText } from '../../playback/auto-play.ts';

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
  const tempo = beatmapTempo(beatmap.timingPoints, lastObjectEnd(processed.hitObjects));
  return {
    circles,
    sliders,
    spinners,
    bpmMin: tempo.min,
    bpmMax: tempo.max,
    bpmMain: tempo.main,
    maxCombo: processed.maxCombo,
  };
}

/** `+HDDT 1.50×`, or '' for no mods: how the Auto button names what it plays. */
export function autoModsLabel(mods: readonly AppliedMod[]): string {
  return mods.length === 0 ? '' : autoModsText(mods);
}
