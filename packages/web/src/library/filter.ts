/**
 * The library's filter: one state, edited from the filter panel, the removable condition chips
 * under the search box, and the search box itself (whose `key>value` conditions are parsed by
 * `search-syntax.ts`). The beatmaps and replays tabs share it (the projects tab only matches the
 * search box's words against the projects' titles); each tab applies the
 * conditions that concern it (see {@link FilterConditionId}).
 *
 * Pure data and functions, no DOM.
 */

import type { LibrarySource } from '@ord/core';

/** The library screen's tabs. */
export const LIBRARY_TABS = ['beatmaps', 'replays', 'projects'] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];

/** The sources a beatmap set or replay can come from (built-in items are skins only). */
export const BEATMAP_SOURCES = ['stable', 'lazer', 'imported'] as const satisfies readonly Exclude<
  LibrarySource,
  'builtin'
>[];
export type BeatmapSource = (typeof BEATMAP_SOURCES)[number];

/**
 * The difficulty attributes that can be filtered by a range, in the order the panel, the chips
 * and the search box list them.
 */
export const RANGE_KEYS = ['stars', 'ar', 'cs', 'od', 'hp', 'length', 'bpm'] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];

/**
 * How a range is shown and compared.
 *
 * Values are compared after rounding the item's value to `decimals` decimals (half away from
 * zero), so that `ar=9.3` matches an AR the list shows as 9.3, `length=90` matches 1:29.6, and
 * `stars>=6` matches 5.995 (shown as 6.00) but not 5.994. The bounds themselves are used as
 * given.
 */
export interface RangeSpec {
  /** Shown in the panel and on chips: `Stars`, `AR`, ... */
  readonly label: string;
  /**
   * The slider's ends. A thumb at `min` means "no lower bound" and at `max` "no upper bound":
   * the slider cannot express a bound beyond them, the search box can (`bpm>400`).
   */
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly decimals: number;
  /** The slider's `max` end is labelled `max+` (values above it exist). */
  readonly openEnded: boolean;
}

/**
 * The ranges. Units: stars as osu! shows them; AR, CS, OD and HP with no mods; `length` in
 * seconds (from `DifficultyInfo.lengthMs`); `bpm` in beats per minute (`DifficultyInfo.bpm`).
 */
export const RANGE_SPECS: Readonly<Record<RangeKey, RangeSpec>> = {
  stars: { label: 'Stars', min: 0, max: 10, step: 0.1, decimals: 2, openEnded: true },
  ar: { label: 'AR', min: 0, max: 10, step: 0.1, decimals: 1, openEnded: false },
  cs: { label: 'CS', min: 0, max: 10, step: 0.1, decimals: 1, openEnded: false },
  od: { label: 'OD', min: 0, max: 10, step: 0.1, decimals: 1, openEnded: false },
  hp: { label: 'HP', min: 0, max: 10, step: 0.1, decimals: 1, openEnded: false },
  length: { label: 'Length', min: 0, max: 600, step: 5, decimals: 0, openEnded: true },
  bpm: { label: 'BPM', min: 60, max: 300, step: 5, decimals: 0, openEnded: true },
};

/** One end of a range. */
export interface RangeBound {
  readonly value: number;
  /** `>=`/`<=` when true, `>`/`<` when false. */
  readonly inclusive: boolean;
}

/**
 * A range condition; null ends are open. Both null means the range is not filtered. `min`
 * above `max` is kept as typed and matches nothing. An item whose value is unknown (a star
 * rating or BPM not computed yet, null) never matches a range with any bound.
 */
export interface RangeFilter {
  readonly min: RangeBound | null;
  readonly max: RangeBound | null;
}

/** "Date added" (beatmaps tab) or "date played" (replays tab) presets: the last 7, 30 or 90 days. */
export const DATE_PRESETS = ['all', 'd7', 'd30', 'd90'] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

/** The mods the replays tab filters by, in the order the prefs store them; `NM` means "no mods". */
export const MOD_FILTER_ACRONYMS = ['NM', 'EZ', 'NF', 'HT', 'HR', 'DT', 'NC', 'HD', 'FL'] as const;
export type ModFilterAcronym = (typeof MOD_FILTER_ACRONYMS)[number];

/** Which client recorded a replay (`ReplayInfo.client`); replays tab only. */
export type ClientFilter = 'all' | 'stable' | 'lazer';

/**
 * The whole filter. Text matching is case-insensitive after Unicode NFC folding (core's
 * `foldName`); the free text is split on white space and every word must be found (AND).
 *
 * Beatmaps tab: a set is listed when it passes the set-level conditions (`sources`, `date`,
 * `onlyWithReplays`) and at least one of its difficulties passes the difficulty-level ones
 * (`ranges`, `difficultyName`, `text`); those difficulties are its matches. A word of `text`
 * found in the set's own fields (title, artist, source names, players of its replays) counts
 * for every difficulty; one found only in a difficulty's fields (difficulty name, mapper, MD5)
 * counts for that difficulty only.
 *
 * Replays tab: a replay is listed when it passes `sources`, `client`, `date`, `mods`, `player`,
 * and the difficulty-level conditions applied to its difficulty, with two differences: the
 * `stars` range uses the replay's own star rating (under its mods, as the table shows it), and
 * `text` searches the set's fields without the players of its replays (title, artist, source
 * names), the difficulty's fields, and the replay's own player name, beatmap MD5 and file
 * name; so a player's name lists only that player's replays. A replay whose
 * beatmap is not in the library matches no range or `difficultyName` condition, but can match
 * `text` through its own fields.
 */
export interface LibraryFilter {
  /** The free text of the search box (its conditions removed); '' for none. */
  readonly text: string;
  readonly ranges: Readonly<Record<RangeKey, RangeFilter>>;
  /**
   * Text the difficulty name must contain, as a whole (folded substring, not split into words);
   * '' for none.
   */
  readonly difficultyName: string;
  /**
   * Sources to show; empty means all. An item is shown when any of its sources (its own and
   * `alsoIn`) is selected.
   */
  readonly sources: readonly BeatmapSource[];
  /** Replays tab only. */
  readonly client: ClientFilter;
  /**
   * Beatmaps tab: the set's `dateAdded` (unknown dates never match a preset other than `all`);
   * replays tab: the replay's `timestamp`. A preset of N days matches times at or after
   * `now - N × 86,400,000 ms`, `now` being given to the query.
   */
  readonly date: DatePreset;
  /** Beatmaps tab only: only sets with at least one replay. */
  readonly onlyWithReplays: boolean;
  /**
   * Replays tab only: the replay must have every selected mod (exact acronyms; `CL` is never
   * considered). When `NM` is selected the replay must have no mod other than `CL`, and the
   * other selected mods are ignored. Empty means any mods.
   */
  readonly mods: readonly ModFilterAcronym[];
  /** Replays tab only: the exact player name (`ReplayInfo.playerName`, trimmed); null for any. */
  readonly player: string | null;
}

/** A range that does not filter. */
export const OPEN_RANGE: RangeFilter = Object.freeze({ min: null, max: null });

/** The filter that shows everything. */
export const EMPTY_FILTER: LibraryFilter = Object.freeze({
  text: '',
  ranges: Object.freeze({
    stars: OPEN_RANGE,
    ar: OPEN_RANGE,
    cs: OPEN_RANGE,
    od: OPEN_RANGE,
    hp: OPEN_RANGE,
    length: OPEN_RANGE,
    bpm: OPEN_RANGE,
  }),
  difficultyName: '',
  sources: Object.freeze([]),
  client: 'all',
  date: 'all',
  onlyWithReplays: false,
  mods: Object.freeze([]),
  player: null,
});

/**
 * One active condition, as a removable chip: `range:<key>` for a range with any bound, then
 * `difficultyName`, `sources`, `client`, `date`, `onlyWithReplays`, `mods`, `player`. The free
 * text is not a condition (it stays in the search box).
 */
export type FilterConditionId =
  | `range:${RangeKey}`
  | 'difficultyName'
  | 'sources'
  | 'client'
  | 'date'
  | 'onlyWithReplays'
  | 'mods'
  | 'player';

/**
 * The active conditions that apply to `tab`, in the order of {@link FilterConditionId} (ranges
 * in {@link RANGE_KEYS} order). Beatmaps tab: no `client`, `mods` or `player`; replays tab: no
 * `onlyWithReplays`. Its length is the number shown on the Filters button.
 */
export function activeConditions(
  filter: LibraryFilter,
  tab: LibraryTab,
): readonly FilterConditionId[] {
  const ids: FilterConditionId[] = [];
  for (const key of RANGE_KEYS) {
    const range = filter.ranges[key];
    if (range.min !== null || range.max !== null) ids.push(`range:${key}`);
  }
  if (filter.difficultyName !== '') ids.push('difficultyName');
  if (filter.sources.length > 0) ids.push('sources');
  if (tab === 'replays' && filter.client !== 'all') ids.push('client');
  if (filter.date !== 'all') ids.push('date');
  if (tab === 'beatmaps' && filter.onlyWithReplays) ids.push('onlyWithReplays');
  if (tab === 'replays' && filter.mods.length > 0) ids.push('mods');
  if (tab === 'replays' && filter.player !== null) ids.push('player');
  return ids;
}

/** `filter` with one condition reset to its value in {@link EMPTY_FILTER}. */
export function clearCondition(filter: LibraryFilter, id: FilterConditionId): LibraryFilter {
  if (id.startsWith('range:')) {
    const key = id.slice('range:'.length) as RangeKey;
    return { ...filter, ranges: { ...filter.ranges, [key]: OPEN_RANGE } };
  }
  const field = id as Exclude<FilterConditionId, `range:${RangeKey}`>;
  return { ...filter, [field]: EMPTY_FILTER[field] };
}
