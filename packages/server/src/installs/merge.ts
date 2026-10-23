/**
 * Listing the same content once when it is in several sources. A player with
 * both osu! stable and osu!lazer has most beatmaps in both (lazer imports
 * stable's), and lazer keeps copies of stable's replays.
 *
 * - Beatmap sets are the same when their osu!standard difficulties have
 *   exactly the same set of MD5s; an updated version of a set (other MD5s)
 *   is listed separately.
 * - Replays are the same when their files are (equal ids: every source
 *   names a replay by the start of its file's SHA-256).
 * - Skins are never merged: equal names do not mean equal files.
 * - Two items of one source are never merged: two folders of one
 *   installation are two rows, as that installation itself lists them (a
 *   set copied to another folder by hand, say), and each keeps its own files.
 *
 * A set's `dateAdded` is the earliest of its copies' dates.
 *
 * The item listed is the one of the first source in the order given
 * (imported, stable, lazer: the app's own copy first, then plain files
 * before lazer's hashed store); the library ids of the others go into its
 * `alsoIn`, in the same order.
 */

import { parseLibraryId } from '@ord/core';
import type { BeatmapSetInfo, ReplayInfo } from '@ord/core';
import { compareCodeUnits } from '../ordering.ts';

/**
 * Merges `sources` (in priority order): the first item of each key, with the
 * ids of the other sources' items of that key; never two items of one source.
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

/** The identity of a replay's file: its id without the source. */
function replayKey(replay: ReplayInfo): string {
  return parseLibraryId(replay.id)?.id ?? replay.id;
}

/** Each set once, `sources` in priority order (see the module comment). */
export function mergeBeatmapSets(
  sources: readonly (readonly BeatmapSetInfo[])[],
): BeatmapSetInfo[] {
  return mergeBy(sources, setKey, (listed, other) => {
    // Added when the first of its copies was.
    const dates = [listed.dateAdded, other.dateAdded].filter((date) => typeof date === 'number');
    if (dates.length > 0) listed.dateAdded = Math.min(...dates);
  });
}

/** Each replay once, `sources` in priority order, newest first (see the module comment). */
export function mergeReplays(sources: readonly (readonly ReplayInfo[])[]): ReplayInfo[] {
  return mergeBy(sources, replayKey).sort(
    (a, b) => b.timestamp - a.timestamp || compareCodeUnits(a.id, b.id),
  );
}
