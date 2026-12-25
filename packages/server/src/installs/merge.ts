// Listing the same content once when it is in several sources (lazer imports stable's beatmaps and
// copies its replays). Skins are never merged: equal names do not mean equal files.

import { parseLibraryId } from '@ord/core';
import type { BeatmapSetInfo, ReplayInfo } from '@ord/core';
import { compareCodeUnits } from '../ordering.ts';

/**
 * Merges `sources` (in priority order): the first item of each key, with the ids of the other
 * sources' items of that key; never two items of one source: two folders of one installation are
 * two rows, each keeping its own files.
 */
function mergeBy<T extends { id: string; alsoIn?: string[] }>(
  sources: readonly (readonly T[])[],
  keyOf: (item: T) => string,
  combine: (listed: T, other: T) => void = () => {},
): T[] {
  const merged: T[] = [];
  /** Per key, the items listed and the sources each one already holds. */
  const byKey = new Map<string, { item: T; sources: Set<number> }[]>();
  sources.forEach((items, source) => {
    for (const item of items) {
      const key = keyOf(item);
      const entries = byKey.get(key) ?? [];
      byKey.set(key, entries);
      const entry = entries.find((candidate) => !candidate.sources.has(source));
      if (entry === undefined) {
        // Copied, so that items held by a source are never changed.
        const { alsoIn: _ignored, ...rest } = item;
        const copy = rest as T;
        entries.push({ item: copy, sources: new Set([source]) });
        merged.push(copy);
      } else {
        entry.item.alsoIn = [...(entry.item.alsoIn ?? []), item.id];
        entry.sources.add(source);
        combine(entry.item, item);
      }
    }
  });
  return merged;
}

/** The identity of a set's content: its osu!standard MD5s, sorted. */
function setKey(set: BeatmapSetInfo): string {
  return [...new Set(set.difficulties.map((difficulty) => difficulty.md5))]
    .sort(compareCodeUnits)
    .join(',');
}

/** Every source names a replay by the start of its file's SHA-256. */
function replayKey(replay: ReplayInfo): string {
  return parseLibraryId(replay.id)?.id ?? replay.id;
}

/** Each set once, `sources` in priority order (the app's own copies, then stable, then lazer). */
export function mergeBeatmapSets(
  sources: readonly (readonly BeatmapSetInfo[])[],
): BeatmapSetInfo[] {
  return mergeBy(sources, setKey, (listed, other) => {
    // Added when the first of its copies was.
    const dates = [listed.dateAdded, other.dateAdded].filter((date) => typeof date === 'number');
    if (dates.length > 0) listed.dateAdded = Math.min(...dates);
  });
}

/** Each replay once, `sources` in priority order, newest first. */
export function mergeReplays(sources: readonly (readonly ReplayInfo[])[]): ReplayInfo[] {
  return mergeBy(sources, replayKey).sort(
    (a, b) => b.timestamp - a.timestamp || compareCodeUnits(a.id, b.id),
  );
}
