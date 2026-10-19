/** Matching imported replays to difficulties, and how a replay is described in the list. Pure. */

import { accuracy } from '@ord/core';
import type { AppliedMod, BeatmapSetInfo, ReplayCounts, ReplayInfo } from '@ord/core';

/** The library's replays: by the MD5 of the difficulty they were played on, and those of no listed difficulty. */
export interface ReplayGroups {
  /** Replays of each listed difficulty, by `DifficultyInfo.md5`; each list keeps the given order. */
  readonly byBeatmap: ReadonlyMap<string, readonly ReplayInfo[]>;
  /** Replays whose beatmap is not in the library (or not known), in the given order. */
  readonly unmatched: readonly ReplayInfo[];
}

export function groupReplays(
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
): ReplayGroups {
  const known = new Set(sets.flatMap((set) => set.difficulties.map((d) => d.md5)));
  const byBeatmap = new Map<string, ReplayInfo[]>();
  const unmatched: ReplayInfo[] = [];
  for (const replay of replays) {
    const md5 = replay.beatmapMd5;
    if (md5 === null || !known.has(md5)) {
      unmatched.push(replay);
      continue;
    }
    const list = byBeatmap.get(md5);
    if (list) list.push(replay);
    else byBeatmap.set(md5, [replay]);
  }
  return { byBeatmap, unmatched };
}

/** Accuracy (0–1) of the header's counts (see `accuracy`: 1 when nothing was judged). */
export function replayAccuracy(counts: ReplayCounts): number {
  return accuracy({
    count300: counts.n300,
    count100: counts.n100,
    count50: counts.n50,
    countMiss: counts.miss,
  });
}

/** `98.76%`: two decimals, rounded down as the game shows it. */
export function formatAccuracy(accuracy: number): string {
  return `${(Math.floor(accuracy * 10_000 + 1e-9) / 100).toFixed(2)}%`;
}

/**
 * The acronyms to show for a play's mods: Classic (`CL`), which only marks
 * a stable replay, left out; `NM` when nothing else is left.
 */
export function shownMods(mods: readonly AppliedMod[]): string[] {
  const acronyms = mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL');
  return acronyms.length > 0 ? acronyms : ['NM'];
}

/** A play's date as `YYYY-MM-DD`, in local time. */
export function formatReplayDate(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The secondary text of a replay row: accuracy, judgement counts, max combo and date. */
export function replayLabel(replay: ReplayInfo): string {
  const { n300, n100, n50, miss } = replay.counts;
  return [
    formatAccuracy(replayAccuracy(replay.counts)),
    `${n300} / ${n100} / ${n50} / ${miss}`,
    `${replay.maxCombo}x`,
    formatReplayDate(replay.timestamp),
  ].join(' · ');
}

/** The name to show for a replay's player. */
export function playerLabel(replay: Pick<ReplayInfo, 'playerName'>): string {
  return replay.playerName?.trim() || 'Unknown player';
}
