/**
 * A difficulty's tempo as osu! shows it: the slowest and fastest BPM of its red lines up to the
 * end of its last object, and the one that lasts longest (as lazer's `GetMostCommonBeatLength`).
 * Pure.
 */

import { bpmOfBeatLength, mainBpm, processBeatmap } from '@ord/core';
import type { Beatmap } from '@ord/core';

export interface BeatmapTempo {
  readonly min: number | null;
  readonly max: number | null;
  readonly main: number | null;
}

/** The tempo of a parsed difficulty (with no mods). */
export function beatmapTempo(beatmap: Beatmap): BeatmapTempo {
  const processed = processBeatmap(beatmap, { mods: [] });
  const last = processed.hitObjects.reduce((time, object) => Math.max(time, object.endTime), 0);
  const red = beatmap.timingPoints.filter((point) => point.uninherited && point.beatLength > 0);
  // The range covers the red lines up to the end of the last object (the first always counts).
  let min: number | null = null;
  let max: number | null = null;
  const first = Math.min(...red.map((point) => point.time));
  for (const point of red) {
    if (point.time > last && point.time !== first) continue;
    const bpm = bpmOfBeatLength(point.beatLength);
    min = min === null ? bpm : Math.min(min, bpm);
    max = max === null ? bpm : Math.max(max, bpm);
  }
  return { min, max, main: mainBpm(red, last) };
}
