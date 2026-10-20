/** Matching the library's replays to difficulties, and how a replay is described in the list. Pure. */

import { accuracy, parseLibraryId } from '@ord/core';
import type {
  AppliedMod,
  BeatmapSetInfo,
  LibrarySource,
  ReplayCounts,
  ReplayInfo,
} from '@ord/core';

/** The library's replays: by the difficulty they were played on, and those of no listed difficulty. */
export interface ReplayGroups {
  /**
   * Replays of each listed difficulty, by {@link difficultyKey} of the set
   * and the difficulty's MD5; each list keeps the given order.
   */
  readonly byBeatmap: ReadonlyMap<string, readonly ReplayInfo[]>;
  /** Replays whose beatmap is not in the library (or not known), in the given order. */
  readonly unmatched: readonly ReplayInfo[];
}

/** The key of a difficulty in {@link ReplayGroups.byBeatmap}. */
export function difficultyKey(setId: string, md5: string): string {
  return `${setId}\n${md5}`;
}

/** The order in which sources are preferred for a replay of a difficulty in several listed sets. */
const SOURCE_PREFERENCE: readonly LibrarySource[] = ['imported', 'stable', 'lazer'];

function sourceOf(id: string): LibrarySource | undefined {
  return parseLibraryId(id)?.source;
}

/**
 * The set a replay is listed under when several listed sets have its
 * difficulty (different versions of a set in different sources): the one of
 * the replay's own source, otherwise imported, stable, lazer, in that order.
 */
function preferredSet(candidates: readonly BeatmapSetInfo[], replay: ReplayInfo): BeatmapSetInfo {
  const own = sourceOf(replay.id);
  for (const source of [own, ...SOURCE_PREFERENCE]) {
    const found = candidates.find((set) => sourceOf(set.id) === source);
    if (found) return found;
  }
  return candidates[0]!;
}

export function groupReplays(
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
): ReplayGroups {
  const setsByMd5 = new Map<string, BeatmapSetInfo[]>();
  for (const set of sets) {
    for (const md5 of new Set(set.difficulties.map((difficulty) => difficulty.md5))) {
      const list = setsByMd5.get(md5);
      if (list) list.push(set);
      else setsByMd5.set(md5, [set]);
    }
  }
  const byBeatmap = new Map<string, ReplayInfo[]>();
  const unmatched: ReplayInfo[] = [];
  for (const replay of replays) {
    const md5 = replay.beatmapMd5;
    const candidates = md5 === null ? undefined : setsByMd5.get(md5);
    if (md5 === null || candidates === undefined) {
      unmatched.push(replay);
      continue;
    }
    const key = difficultyKey(preferredSet(candidates, replay).id, md5);
    const list = byBeatmap.get(key);
    if (list) list.push(replay);
    else byBeatmap.set(key, [replay]);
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
