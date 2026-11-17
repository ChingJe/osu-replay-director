/**
 * The library screen's remembered state (part of the prefs, see `prefs.ts`): its shape, its
 * default, and how it is read back from storage, where anything may be missing or malformed.
 */

import { isMd5Hex, parseLibraryId } from '@ord/core';
import {
  BEATMAP_SOURCES,
  DATE_PRESETS,
  EMPTY_FILTER,
  LIBRARY_TABS,
  MOD_FILTER_ACRONYMS,
  RANGE_KEYS,
} from '../library/filter.ts';
import type {
  ClientFilter,
  LibraryFilter,
  LibraryTab,
  RangeBound,
  RangeFilter,
  RangeKey,
} from '../library/filter.ts';
import {
  BEATMAP_SORT_KEYS,
  DEFAULT_BEATMAP_SORT,
  DEFAULT_REPLAY_SORT,
  REPLAY_SORT_KEYS,
} from '../library/query.ts';
import type { BeatmapSort, ReplaySort, SortOrder } from '../library/query.ts';

/**
 * The library screen's state that is restored on the next start. The search box's free text
 * is not kept (`filter.text` is always '' when read back); its conditions are, as part of the
 * filter.
 */
export interface LibraryPrefs {
  /** The tab shown; the beatmaps tab the first time. */
  readonly tab: LibraryTab;
  readonly filter: LibraryFilter;
  readonly beatmapSort: BeatmapSort;
  readonly replaySort: ReplaySort;
  /**
   * The selected difficulty: its set's library id and its MD5 (lower-case hex). Null for none;
   * ignored on restore when it is no longer listed.
   */
  readonly selection: { readonly setId: string; readonly md5: string } | null;
  /**
   * Ask before deleting imported items; false once the user ticks "Don't ask again" in the
   * confirmation. True by default.
   */
  readonly confirmDelete: boolean;
  /**
   * Keeps the videos of the beatmaps in imported `.osz` files. Off by default: they are large.
   * It is what an import does when it does not ask (`askBeatmapVideos`), and the dialog's
   * default button.
   */
  readonly importBeatmapVideos: boolean;
  /**
   * Asks before importing beatmap sets that have videos; false once the user ticks "Don't ask
   * again" in the question (the setting then keeps the answer). True by default.
   */
  readonly askBeatmapVideos: boolean;
}

export const DEFAULT_LIBRARY_PREFS: LibraryPrefs = Object.freeze({
  tab: 'beatmaps',
  filter: EMPTY_FILTER,
  beatmapSort: DEFAULT_BEATMAP_SORT,
  replaySort: DEFAULT_REPLAY_SORT,
  selection: null,
  confirmDelete: true,
  importBeatmapVideos: false,
  askBeatmapVideos: true,
});

/** Longest stored difficulty name or player name kept; longer ones are dropped. */
const MAX_STORED_TEXT = 200;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return (options as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

/** The members of `options` that `value` (an array) holds, once each, in the order of `options`. */
function subset<T extends string>(options: readonly T[], value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return options.filter((option) => value.includes(option));
}

function bound(value: unknown): RangeBound | null {
  const { value: number, inclusive } = record(value);
  if (typeof number !== 'number' || !Number.isFinite(number)) return null;
  if (typeof inclusive !== 'boolean') return null;
  return { value: number, inclusive };
}

function range(value: unknown): RangeFilter {
  const source = record(value);
  return { min: bound(source.min), max: bound(source.max) };
}

function storedText(value: unknown): string {
  return typeof value === 'string' && value.length <= MAX_STORED_TEXT ? value.trim() : '';
}

/** A stored filter; each field that is missing or malformed takes its value in `EMPTY_FILTER`. */
function parseFilter(value: unknown): LibraryFilter {
  const source = record(value);
  const rawRanges = record(source.ranges);
  const ranges = {} as Record<RangeKey, RangeFilter>;
  for (const key of RANGE_KEYS) ranges[key] = range(rawRanges[key]);
  const player = storedText(source.player);
  return {
    text: '',
    ranges,
    difficultyName: storedText(source.difficultyName),
    sources: subset(BEATMAP_SOURCES, source.sources),
    client: oneOf<ClientFilter>(['all', 'stable', 'lazer'], source.client, EMPTY_FILTER.client),
    date: oneOf(DATE_PRESETS, source.date, EMPTY_FILTER.date),
    onlyWithReplays:
      typeof source.onlyWithReplays === 'boolean'
        ? source.onlyWithReplays
        : EMPTY_FILTER.onlyWithReplays,
    mods: subset(MOD_FILTER_ACRONYMS, source.mods),
    player: player === '' ? null : player,
  };
}

/** A stored sort, or `fallback` when its key or direction is not one of the known ones. */
function parseSort<K extends string>(
  keys: readonly K[],
  value: unknown,
  fallback: SortOrder<K>,
): SortOrder<K> {
  const { key, direction } = record(value);
  if (!(keys as readonly unknown[]).includes(key)) return fallback;
  if (direction !== 'asc' && direction !== 'desc') return fallback;
  return { key: key as K, direction };
}

function parseSelection(value: unknown): LibraryPrefs['selection'] {
  const { setId, md5 } = record(value);
  if (typeof setId !== 'string' || parseLibraryId(setId) === null || !isMd5Hex(md5)) return null;
  return { setId, md5 };
}

/**
 * The library's prefs from stored data (`Prefs.library`). Each field that is missing or malformed takes its default.
 */
export function parseLibraryPrefs(value: unknown): LibraryPrefs {
  const source = record(value);
  return {
    tab: oneOf(LIBRARY_TABS, source.tab, DEFAULT_LIBRARY_PREFS.tab),
    filter: parseFilter(source.filter),
    beatmapSort: parseSort(BEATMAP_SORT_KEYS, source.beatmapSort, DEFAULT_BEATMAP_SORT),
    replaySort: parseSort(REPLAY_SORT_KEYS, source.replaySort, DEFAULT_REPLAY_SORT),
    selection: parseSelection(source.selection),
    confirmDelete: flag(source.confirmDelete, DEFAULT_LIBRARY_PREFS.confirmDelete),
    importBeatmapVideos: flag(
      source.importBeatmapVideos,
      DEFAULT_LIBRARY_PREFS.importBeatmapVideos,
    ),
    askBeatmapVideos: flag(source.askBeatmapVideos, DEFAULT_LIBRARY_PREFS.askBeatmapVideos),
  };
}
