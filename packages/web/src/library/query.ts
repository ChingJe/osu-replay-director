/**
 * Filtering and sorting the {@link LibraryIndex} for the two tabs. Pure functions; `now` is
 * passed in (for the date presets) so that results do not depend on the clock.
 *
 * Text comparisons use one collator: `Intl.Collator('en', { sensitivity: 'base', numeric:
 * true })` (case- and accent-insensitive, `2` before `10`). Values that are unknown (null star
 * ratings, dates, pp) always sort after the known ones, in either direction.
 *
 * The sort's direction applies to its key only: the tie-breakers below always run in their own
 * stated direction, and the final tie-break on `id` compares UTF-16 code units (plain `<`), so
 * the order is total and the same on every machine.
 */

import type { LibraryFilter } from './filter.ts';
import type {
  IndexedDifficulty,
  IndexedReplay,
  IndexedSet,
  LibraryIndex,
} from './library-index.ts';

/** A sort: a key and a direction. */
export interface SortOrder<K extends string> {
  readonly key: K;
  readonly direction: 'asc' | 'desc';
}

/**
 * Sorts of the beatmaps tab. Ties are broken by title, then artist (both ascending), then id.
 * - `title`, `artist`: the set's;
 * - `stars`: the highest star rating among the set's matching difficulties;
 * - `added`: `dateAdded`;
 * - `played`: `lastPlayed`;
 * - `replays`: `replayCount`.
 */
export const BEATMAP_SORT_KEYS = [
  'title',
  'artist',
  'stars',
  'added',
  'played',
  'replays',
] as const;
export type BeatmapSortKey = (typeof BEATMAP_SORT_KEYS)[number];
export type BeatmapSort = SortOrder<BeatmapSortKey>;

/**
 * Sorts of the replays tab (its table's columns). Ties are broken by date, newest first, then
 * id.
 * - `grade`: XH, X, SH, S, A, B, C, D, F is descending (best first);
 * - `player`: `player` (unknown last);
 * - `beatmap`: the beatmap's title, then difficulty name (unknown beatmaps last);
 * - `stars`, `pp`, `accuracy`: the replay's;
 * - `mods`: the acronyms shown (without `CL`, in core's canonical order) joined, no mods
 *   first when ascending;
 * - `combo`: `info.maxCombo`; `misses`: `info.counts.miss`; `score`: `info.score`;
 * - `date`: `info.timestamp`;
 * - `source`: the replay's best-ranked source in the order stable, lazer, imported (a replay in
 *   both stable and lazer sorts as stable).
 */
export const REPLAY_SORT_KEYS = [
  'grade',
  'player',
  'beatmap',
  'stars',
  'mods',
  'accuracy',
  'combo',
  'misses',
  'pp',
  'date',
  'source',
  'score',
] as const;
export type ReplaySortKey = (typeof REPLAY_SORT_KEYS)[number];
export type ReplaySort = SortOrder<ReplaySortKey>;

/** The first sorts, until the user picks others: title A→Z, and newest replays first. */
export const DEFAULT_BEATMAP_SORT: BeatmapSort = Object.freeze({ key: 'title', direction: 'asc' });
export const DEFAULT_REPLAY_SORT: ReplaySort = Object.freeze({ key: 'date', direction: 'desc' });

/** A listed set and the difficulties of it that match the filter. */
export interface SetMatch {
  readonly set: IndexedSet;
  /**
   * Its matching difficulties, in the set's display order; never empty. Every difficulty when
   * no difficulty-level condition is active.
   */
  readonly matches: readonly IndexedDifficulty[];
}

export interface BeatmapResults {
  /** The sets to list, sorted. */
  readonly sets: readonly SetMatch[];
  /** Total of `matches` over `sets`, for "n of m difficulties". */
  readonly matchedDifficulties: number;
  /** Any condition of the beatmaps tab, or text, is active (the list shows "n of m"). */
  readonly filtered: boolean;
}

export interface ReplayResults {
  /** The replays to list, sorted. */
  readonly replays: readonly IndexedReplay[];
  /** Any condition of the replays tab, or text, is active. */
  readonly filtered: boolean;
}

/** The beatmaps tab: the sets that pass `filter` (see `LibraryFilter`), sorted. */
export function queryBeatmaps(
  _index: LibraryIndex,
  _filter: LibraryFilter,
  _sort: BeatmapSort,
  _now: number,
): BeatmapResults {
  throw new Error('not implemented');
}

/** The replays tab: the replays that pass `filter` (see `LibraryFilter`), sorted. */
export function queryReplays(
  _index: LibraryIndex,
  _filter: LibraryFilter,
  _sort: ReplaySort,
  _now: number,
): ReplayResults {
  throw new Error('not implemented');
}
