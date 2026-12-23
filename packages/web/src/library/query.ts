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

import { REPLAY_GRADES, acronymsInWrittenOrder, foldName, normalizeMods } from '@ord/core';
import type { ReplayGrade } from '@ord/core';
import { RANGE_KEYS, RANGE_SPECS, activeConditions } from './filter.ts';
import type { BeatmapSource, LibraryFilter, RangeFilter, RangeKey } from './filter.ts';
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
 * - `mods`: the acronyms shown (without `CL`, in the order they are written) joined, no
 *   mods first when ascending;
 * - `combo`: `info.maxCombo`; `misses`: `info.counts.miss`; `score`: `info.score`;
 * - `date`: `info.timestamp`;
 * - `length`: the beatmap's length at the replay's speed (unknown beatmaps last);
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
  'length',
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

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const DAY_MS = 86_400_000;
const PRESET_DAYS = { d7: 7, d30: 30, d90: 90 } as const;

/** The earliest time the date preset accepts, or null for `all`. */
function dateLimit(filter: LibraryFilter, now: number): number | null {
  return filter.date === 'all' ? null : now - PRESET_DAYS[filter.date] * DAY_MS;
}

/** The free text's words, folded; empty when there is no text. */
function searchWords(filter: LibraryFilter): string[] {
  return foldName(filter.text)
    .split(/\s+/)
    .filter((word) => word !== '');
}

/**
 * `value` rounded to `decimals` decimals, half away from zero. The tolerance absorbs binary
 * representation errors, so that 5.995 (stored as 5.99499...) rounds up like the number written.
 */
function roundHalfAway(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.floor(Math.abs(value) * factor + 0.5 + 1e-9) / factor;
  return value < 0 ? -rounded : rounded;
}

/** An active range, ready to test values against. */
interface RangeTest {
  readonly key: RangeKey;
  readonly test: (value: number | null) => boolean;
}

function rangeTest(key: RangeKey, range: RangeFilter): RangeTest {
  const { decimals } = RANGE_SPECS[key];
  const { min, max } = range;
  return {
    key,
    test: (value) => {
      if (value === null) return false;
      const rounded = roundHalfAway(value, decimals);
      if (min !== null && (min.inclusive ? rounded < min.value : rounded <= min.value)) {
        return false;
      }
      return !(max !== null && (max.inclusive ? rounded > max.value : rounded >= max.value));
    },
  };
}

/** The ranges of `filter` with any bound. */
function rangeTests(filter: LibraryFilter): RangeTest[] {
  return RANGE_KEYS.filter((key) => {
    const range = filter.ranges[key];
    return range.min !== null || range.max !== null;
  }).map((key) => rangeTest(key, filter.ranges[key]));
}

/** A difficulty's value for a range (the NoMod one). */
function difficultyValue(difficulty: IndexedDifficulty, key: RangeKey): number | null {
  switch (key) {
    case 'stars':
      return difficulty.starRating;
    case 'length':
      return difficulty.lengthSeconds;
    case 'bpm':
      return difficulty.bpm;
    default:
      return difficulty.info[key];
  }
}

/** Folded difficulty names, computed once per difficulty for the `difficultyName` condition. */
const foldedNames = new WeakMap<IndexedDifficulty, string>();

function foldedName(difficulty: IndexedDifficulty): string {
  let name = foldedNames.get(difficulty);
  if (name === undefined) {
    name = foldName(difficulty.info.version);
    foldedNames.set(difficulty, name);
  }
  return name;
}

/** The conditions on a difficulty, shared by both tabs. */
interface DifficultyConditions {
  readonly ranges: readonly RangeTest[];
  /** Folded; '' for none. */
  readonly name: string;
  readonly words: readonly string[];
}

function difficultyConditions(filter: LibraryFilter): DifficultyConditions {
  return {
    ranges: rangeTests(filter),
    name: foldName(filter.difficultyName),
    words: searchWords(filter),
  };
}

function hasDifficultyConditions(conditions: DifficultyConditions): boolean {
  return conditions.ranges.length > 0 || conditions.name !== '' || conditions.words.length > 0;
}

/** Whether any of `sources` is selected (an empty selection selects all). */
function sourceSelected(
  selected: readonly BeatmapSource[],
  sources: readonly BeatmapSource[],
): boolean {
  return selected.length === 0 || sources.some((source) => selected.includes(source));
}

/**
 * A value to sort by: a number, or texts compared in turn with the collator. Null when
 * unknown: unknown values sort last, whatever the direction.
 */
type SortValue = number | readonly string[];

function compareValues(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' || typeof b === 'number') return Number(a) - Number(b);
  for (let i = 0; i < a.length; i++) {
    const order = collator.compare(a[i]!, b[i] ?? '');
    if (order !== 0) return order;
  }
  return 0;
}

/** Compares by sort values in the direction's `sign`, unknown values last. */
function compareSortValues(a: SortValue | null, b: SortValue | null, sign: number): number {
  if (a === null || b === null) return a === null ? (b === null ? 0 : 1) : -1;
  return sign * compareValues(a, b);
}

/** The beatmaps tab: the sets that pass `filter` (see `LibraryFilter`), sorted. */
export function queryBeatmaps(
  index: LibraryIndex,
  filter: LibraryFilter,
  sort: BeatmapSort,
  now: number,
): BeatmapResults {
  const conditions = difficultyConditions(filter);
  const anyDifficultyCondition = hasDifficultyConditions(conditions);
  const since = dateLimit(filter, now);
  const listed: SetMatch[] = [];
  let matchedDifficulties = 0;
  for (const set of index.sets) {
    if (!sourceSelected(filter.sources, set.sources)) continue;
    if (since !== null && (set.dateAdded === null || set.dateAdded < since)) continue;
    if (filter.onlyWithReplays && set.replayCount === 0) continue;
    let matches = set.difficulties;
    if (anyDifficultyCondition) {
      // Words found in the set's own fields count for every difficulty.
      const words = conditions.words.filter((word) => !set.searchText.includes(word));
      matches = set.difficulties.filter(
        (difficulty) =>
          conditions.ranges.every(({ key, test }) => test(difficultyValue(difficulty, key))) &&
          (conditions.name === '' || foldedName(difficulty).includes(conditions.name)) &&
          words.every((word) => difficulty.searchText.includes(word)),
      );
    }
    if (matches.length === 0) continue;
    listed.push({ set, matches });
    matchedDifficulties += matches.length;
  }
  return {
    sets: sortSets(listed, sort),
    matchedDifficulties,
    filtered: activeConditions(filter, 'beatmaps').length > 0 || conditions.words.length > 0,
  };
}

/** The highest known star rating among `difficulties`, null when none is known. */
function highestStars(difficulties: readonly IndexedDifficulty[]): number | null {
  let highest: number | null = null;
  for (const { starRating } of difficulties) {
    if (starRating !== null && (highest === null || starRating > highest)) highest = starRating;
  }
  return highest;
}

function setSortValue(match: SetMatch, key: BeatmapSortKey): SortValue | null {
  const { set } = match;
  switch (key) {
    case 'title':
      return [set.info.title];
    case 'artist':
      return [set.info.artist];
    case 'stars':
      return highestStars(match.matches);
    case 'added':
      return set.dateAdded;
    case 'played':
      return set.lastPlayed;
    case 'replays':
      return set.replayCount;
  }
}

function sortSets(listed: readonly SetMatch[], sort: BeatmapSort): SetMatch[] {
  const sign = sort.direction === 'asc' ? 1 : -1;
  const keyed = listed.map((match) => ({ match, value: setSortValue(match, sort.key) }));
  keyed.sort((a, b) => {
    const x = a.match.set;
    const y = b.match.set;
    return (
      compareSortValues(a.value, b.value, sign) ||
      collator.compare(x.info.title, y.info.title) ||
      collator.compare(x.info.artist, y.info.artist) ||
      byCodeUnits(x.id, y.id)
    );
  });
  return keyed.map(({ match }) => match);
}

/** The acronyms of a play's mods without `CL`, upper-case, once each, in the order they are written. */
function shownAcronyms(replay: IndexedReplay): string[] {
  return acronymsInWrittenOrder(
    normalizeMods(replay.info.mods)
      .map((mod) => mod.acronym)
      .filter((acronym) => acronym !== 'CL'),
  );
}

/** Each index's sets by id, built the first time a replay's set is needed. */
const setMaps = new WeakMap<LibraryIndex, ReadonlyMap<string, IndexedSet>>();

function setOf(index: LibraryIndex, difficulty: IndexedDifficulty): IndexedSet | undefined {
  let sets = setMaps.get(index);
  if (sets === undefined) {
    sets = new Map(index.sets.map((set) => [set.id, set]));
    setMaps.set(index, sets);
  }
  return sets.get(difficulty.setId);
}

/** The replays tab: the replays that pass `filter` (see `LibraryFilter`), sorted. */
export function queryReplays(
  index: LibraryIndex,
  filter: LibraryFilter,
  sort: ReplaySort,
  now: number,
): ReplayResults {
  const conditions = difficultyConditions(filter);
  const since = dateLimit(filter, now);
  const player = filter.player?.trim() ?? null;
  const noMods = filter.mods.includes('NM');
  const listed = index.replays.filter((replay) => {
    if (!sourceSelected(filter.sources, replay.sources)) return false;
    if (filter.client !== 'all' && replay.info.client !== filter.client) return false;
    if (since !== null && replay.info.timestamp < since) return false;
    if (player !== null && replay.player !== player) return false;
    if (filter.mods.length > 0) {
      const acronyms = shownAcronyms(replay);
      if (noMods ? acronyms.length > 0 : !filter.mods.every((mod) => acronyms.includes(mod))) {
        return false;
      }
    }
    const { difficulty } = replay;
    if (difficulty === null) {
      if (conditions.ranges.length > 0 || conditions.name !== '') return false;
    } else {
      const rangesPass = conditions.ranges.every(({ key, test }) =>
        test(key === 'stars' ? replay.starRating : difficultyValue(difficulty, key)),
      );
      if (!rangesPass) return false;
      if (conditions.name !== '' && !foldedName(difficulty).includes(conditions.name)) {
        return false;
      }
    }
    if (conditions.words.length === 0) return true;
    // Not the set's players: a word naming another player must not list this replay.
    const setText =
      difficulty === null ? '' : (setOf(index, difficulty)?.searchTextWithoutPlayers ?? '');
    return conditions.words.every(
      (word) =>
        replay.searchText.includes(word) ||
        (difficulty !== null && (difficulty.searchText.includes(word) || setText.includes(word))),
    );
  });
  return {
    replays: sortReplays(listed, sort),
    filtered: activeConditions(filter, 'replays').length > 0 || conditions.words.length > 0,
  };
}

/** Grades from worst to best. */
const GRADE_ORDER: readonly ReplayGrade[] = REPLAY_GRADES.toReversed();

/** The order in which a replay's best source is picked for the `source` sort. */
const SOURCE_RANK: readonly BeatmapSource[] = ['stable', 'lazer', 'imported'];

function replaySortValue(replay: IndexedReplay, key: ReplaySortKey): SortValue | null {
  const { info, difficulty } = replay;
  switch (key) {
    case 'grade':
      return GRADE_ORDER.indexOf(replay.grade);
    case 'player':
      return replay.player === null ? null : [replay.player];
    case 'beatmap':
      return difficulty === null ? null : [difficulty.info.title, difficulty.info.version];
    case 'stars':
      return replay.starRating;
    case 'mods':
      return [shownAcronyms(replay).join('')];
    case 'accuracy':
      return replay.accuracy;
    case 'combo':
      return info.maxCombo;
    case 'misses':
      return info.counts.miss;
    case 'pp':
      return replay.pp;
    case 'length':
      return replay.lengthMs;
    case 'date':
      return info.timestamp;
    case 'source': {
      const ranks = replay.sources.map((source) => SOURCE_RANK.indexOf(source));
      return ranks.length === 0 ? null : Math.min(...ranks);
    }
    case 'score':
      return info.score;
  }
}

function sortReplays(listed: readonly IndexedReplay[], sort: ReplaySort): IndexedReplay[] {
  const sign = sort.direction === 'asc' ? 1 : -1;
  const keyed = listed.map((replay) => ({ replay, value: replaySortValue(replay, sort.key) }));
  keyed.sort(
    (a, b) =>
      compareSortValues(a.value, b.value, sign) ||
      b.replay.info.timestamp - a.replay.info.timestamp ||
      byCodeUnits(a.replay.id, b.replay.id),
  );
  return keyed.map(({ replay }) => replay);
}
