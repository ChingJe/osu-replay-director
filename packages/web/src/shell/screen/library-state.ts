/**
 * The library screen's state and the rules that move it, apart from the DOM: the tab, the one
 * filter shared by the panel, the condition chips and the search box (kept in step both ways),
 * the sorts, the selected difficulty and replay, and each tab's scroll position. Every change is
 * a new state; the view renders it and keeps the last one to come back to after a playback.
 *
 * Filtering and sorting themselves are the library model's (`library/query.ts`); this module
 * only decides what is selected among its results. Pure.
 */

import { acronymsInWrittenOrder } from '@ord/core';
import type { LocalSourceStatus } from '@ord/core';
import {
  EMPTY_FILTER,
  RANGE_SPECS,
  activeConditions,
  clearCondition,
} from '../../library/filter.ts';
import type {
  DatePreset,
  FilterConditionId,
  LibraryFilter,
  LibraryTab,
  ModFilterAcronym,
  RangeFilter,
  RangeKey,
} from '../../library/filter.ts';
import type { IndexedDifficulty, IndexedReplay } from '../../library/library-index.ts';
import type { BeatmapResults, BeatmapSort, ReplaySort, SetMatch } from '../../library/query.ts';
import { filterFromSearch, formatSearch, parseSearch } from '../../library/search-syntax.ts';
import { formatCount, plural } from '../../text-format.ts';
import type { LibraryPrefs } from '../../prefs/library-prefs.ts';
import { formatLength } from './library-model.ts';

/** A selected difficulty: its set's library id and its MD5 (as `LibraryPrefs.selection`). */
export interface Selection {
  readonly setId: string;
  readonly md5: string;
}

export interface ScreenState {
  readonly tab: LibraryTab;
  readonly filter: LibraryFilter;
  /** What the search box holds: the free text and the conditions, as typed or as formatted. */
  readonly search: string;
  readonly beatmapSort: BeatmapSort;
  readonly replaySort: ReplaySort;
  /** The difficulty shown in the detail panel; null when nothing is listed. */
  readonly selection: Selection | null;
  /** The replay selected in the replays tab; null for none. */
  readonly replayId: string | null;
  /** How far each tab's list is scrolled, in CSS pixels. */
  readonly scroll: Readonly<Record<LibraryTab, number>>;
}

/** The state on start: the remembered tab, filter, sorts and selection; the search box shows the filter's conditions. */
export function initialState(prefs: LibraryPrefs): ScreenState {
  return {
    tab: prefs.tab,
    filter: prefs.filter,
    search: formatSearch(prefs.filter),
    beatmapSort: prefs.beatmapSort,
    replaySort: prefs.replaySort,
    selection: prefs.selection,
    replayId: null,
    scroll: { beatmaps: 0, replays: 0, projects: 0 },
  };
}

/** What the settings page changes of the library's prefs; the rest is the screen's own. */
type LibrarySettings = Pick<
  LibraryPrefs,
  'confirmDelete' | 'importBeatmapVideos' | 'askBeatmapVideos'
>;

function librarySettings({
  confirmDelete,
  importBeatmapVideos,
  askBeatmapVideos,
}: LibrarySettings): LibrarySettings {
  return { confirmDelete, importBeatmapVideos, askBeatmapVideos };
}

/** `own` with what the settings page changed in `next`. */
export function withLibrarySettings(own: LibraryPrefs, next: LibraryPrefs): LibraryPrefs {
  return { ...own, ...librarySettings(next) };
}

/** What is remembered of `state` for the next start: everything but the search box's free text. */
export function libraryPrefsOf(state: ScreenState, settings: LibrarySettings): LibraryPrefs {
  return {
    tab: state.tab,
    filter: { ...state.filter, text: '' },
    beatmapSort: state.beatmapSort,
    replaySort: state.replaySort,
    selection: state.selection,
    ...librarySettings(settings),
  };
}

/** The user typed into the search box: its text and conditions replace the filter's. */
export function withSearch(state: ScreenState, input: string): ScreenState {
  return { ...state, search: input, filter: filterFromSearch(state.filter, parseSearch(input)) };
}

/**
 * The library on its Projects tab with an empty search box, as it opens when the studio shows a
 * play's versions: a search left in the box would hide the versions it was asked to show.
 */
export function showingProjects(state: ScreenState): ScreenState {
  return withSearch({ ...state, tab: 'projects' }, '');
}

/** The panel or a chip changed the filter: the search box is written again from it. */
export function withFilter(state: ScreenState, filter: LibraryFilter): ScreenState {
  return { ...state, filter, search: formatSearch(filter) };
}

/** A chip's remove button. */
export function withoutCondition(state: ScreenState, id: FilterConditionId): ScreenState {
  return withFilter(state, clearCondition(state.filter, id));
}

/** "Clear all" and the panel's Reset: no condition and no text. */
export function withoutFilters(state: ScreenState): ScreenState {
  return withFilter(state, EMPTY_FILTER);
}

export function withScroll(state: ScreenState, tab: LibraryTab, scrollTop: number): ScreenState {
  if (state.scroll[tab] === scrollTop) return state;
  return { ...state, scroll: { ...state.scroll, [tab]: Math.max(0, scrollTop) } };
}

// ---- The filter's chips and panel ---------------------------------------------------------

/** One removable chip under the search box. */
export interface ConditionChip {
  readonly id: FilterConditionId;
  readonly label: string;
}

const DATE_LABELS: Readonly<Record<Exclude<DatePreset, 'all'>, string>> = {
  d7: 'last 7 days',
  d30: 'last 30 days',
  d90: 'last 90 days',
};

const SOURCE_NAMES = { stable: 'stable', lazer: 'lazer', imported: 'Imported' } as const;

/** A value of range `key` as the chips and the panel show it: `2:30` for length, `6.5` for stars. */
export function formatRangeValue(key: RangeKey, value: number): string {
  if (key === 'length') return formatLength(value * 1000);
  return String(Number(value.toFixed(RANGE_SPECS[key].decimals)));
}

/** A range as words: `6–7.5`, `≥ 6`, `< 2:00`, `= 9`; `Any` when it is open. */
export function rangeLabel(key: RangeKey, range: RangeFilter): string {
  const { min, max } = range;
  const value = (bound: number): string => formatRangeValue(key, bound);
  if (min !== null && max !== null) {
    if (min.inclusive && max.inclusive && min.value === max.value) return `= ${value(min.value)}`;
    if (min.inclusive && max.inclusive) return `${value(min.value)}–${value(max.value)}`;
    return `${min.inclusive ? '≥' : '>'} ${value(min.value)}, ${max.inclusive ? '≤' : '<'} ${value(max.value)}`;
  }
  if (min !== null) return `${min.inclusive ? '≥' : '>'} ${value(min.value)}`;
  if (max !== null) return `${max.inclusive ? '≤' : '<'} ${value(max.value)}`;
  return 'Any';
}

/** The chips of the conditions active on `tab`, in the order of `activeConditions`. */
export function conditionChips(filter: LibraryFilter, tab: LibraryTab): ConditionChip[] {
  return activeConditions(filter, tab).map((id): ConditionChip => {
    if (id.startsWith('range:')) {
      const key = id.slice('range:'.length) as RangeKey;
      return { id, label: `${RANGE_SPECS[key].label} ${rangeLabel(key, filter.ranges[key])}` };
    }
    switch (id) {
      case 'difficultyName':
        return { id, label: `Name: “${filter.difficultyName}”` };
      case 'sources':
        return { id, label: `Source: ${filter.sources.map((s) => SOURCE_NAMES[s]).join(', ')}` };
      case 'client':
        return { id, label: `Game: ${filter.client}` };
      case 'date':
        return {
          id,
          label: `${tab === 'replays' ? 'Played' : 'Added'}: ${DATE_LABELS[filter.date as Exclude<DatePreset, 'all'>]}`,
        };
      case 'onlyWithReplays':
        return { id, label: 'Has replays' };
      case 'mods':
        return { id, label: `Mods: ${acronymsInWrittenOrder(filter.mods).join(' + ')}` };
      default:
        return { id, label: `Player: ${filter.player ?? ''}` };
    }
  });
}

/**
 * The slider positions of a range: its bounds clamped to the slider's ends, an open end at the
 * slider's end.
 */
export function sliderPositions(key: RangeKey, range: RangeFilter): [number, number] {
  const { min, max } = RANGE_SPECS[key];
  const clamp = (value: number): number => Math.min(max, Math.max(min, value));
  return [clamp(range.min?.value ?? min), clamp(range.max?.value ?? max)];
}

/**
 * The range two slider thumbs give: inclusive bounds rounded to the slider's step, a thumb at
 * its end meaning no bound on that side. The thumbs may be given in either order.
 */
export function rangeFromSlider(key: RangeKey, a: number, b: number): RangeFilter {
  const { min, max, step } = RANGE_SPECS[key];
  const round = (value: number): number => {
    const steps = Math.round((value - min) / step);
    // Written back through the step's decimals, so that 0.1 * 3 is 0.3 and not 0.30000000000000004.
    const decimals = Math.max(0, -Math.floor(Math.log10(step)));
    return Number((min + steps * step).toFixed(decimals));
  };
  const low = round(Math.min(a, b));
  const high = round(Math.max(a, b));
  return {
    min: low <= min ? null : { value: low, inclusive: true },
    max: high >= max ? null : { value: high, inclusive: true },
  };
}

/** The filter with range `key` replaced. */
export function withRange(filter: LibraryFilter, key: RangeKey, range: RangeFilter): LibraryFilter {
  return { ...filter, ranges: { ...filter.ranges, [key]: range } };
}

/**
 * The mods filter after a click on `acronym`: NM is on its own (selecting it clears the
 * others, selecting another clears NM); any other toggles.
 */
export function toggleModFilter(
  mods: readonly ModFilterAcronym[],
  acronym: ModFilterAcronym,
): ModFilterAcronym[] {
  if (acronym === 'NM') return mods.includes('NM') ? [] : ['NM'];
  const others = mods.filter((mod) => mod !== 'NM');
  return others.includes(acronym) ? others.filter((mod) => mod !== acronym) : [...others, acronym];
}

// ---- Selection ------------------------------------------------------------------------------

/** The index in `results.sets` of the set `setId`; -1 when it is not listed. */
export function setIndexOf(results: BeatmapResults, setId: string): number {
  return results.sets.findIndex((match) => match.set.id === setId);
}

function selectionOf(difficulty: IndexedDifficulty): Selection {
  return { setId: difficulty.setId, md5: difficulty.info.md5 };
}

/** The first matching difficulty of a listed set. */
function firstOf(match: SetMatch): Selection {
  return selectionOf(match.matches[0]!);
}

/**
 * What to select once the results changed. A set no longer listed gives way to the first
 * listed set. When `strict` (the filter changed), a difficulty that no longer matches gives way
 * to its set's first match; otherwise (the library was listed again) any difficulty of a listed
 * set stays, so that a dimmed difficulty the user picked keeps its selection.
 */
export function reconcileSelection(
  results: BeatmapResults,
  selection: Selection | null,
  strict: boolean,
): Selection | null {
  const first = results.sets[0];
  if (first === undefined) return null;
  if (selection === null) return firstOf(first);
  const match = results.sets[setIndexOf(results, selection.setId)];
  if (match === undefined) return firstOf(first);
  const pool = strict ? match.matches : match.set.difficulties;
  return pool.some((difficulty) => difficulty.info.md5 === selection.md5)
    ? selection
    : firstOf(match);
}

/** The selected difficulty among the results, or null when it is not listed. */
export function selectedDifficulty(
  results: BeatmapResults,
  selection: Selection | null,
): IndexedDifficulty | null {
  if (selection === null) return null;
  const match = results.sets[setIndexOf(results, selection.setId)];
  return (
    match?.set.difficulties.find((difficulty) => difficulty.info.md5 === selection.md5) ?? null
  );
}

/**
 * The next (`delta` 1) or previous (-1) matching difficulty from the selection, going on into
 * the neighbouring sets; it stops at either end. From a difficulty that does not match, the
 * step starts at its set's matches.
 */
export function stepDifficulty(
  results: BeatmapResults,
  selection: Selection | null,
  delta: 1 | -1,
): Selection | null {
  const first = results.sets[0];
  if (first === undefined) return null;
  if (selection === null) return firstOf(first);
  const setIndex = setIndexOf(results, selection.setId);
  if (setIndex < 0) return firstOf(first);
  const matches = results.sets[setIndex]!.matches;
  const index = matches.findIndex((difficulty) => difficulty.info.md5 === selection.md5);
  if (index < 0) return selectionOf(delta > 0 ? matches[0]! : matches.at(-1)!);
  const within = matches[index + delta];
  if (within !== undefined) return selectionOf(within);
  const neighbour = results.sets[setIndex + delta];
  if (neighbour === undefined) return selection;
  return selectionOf(delta > 0 ? neighbour.matches[0]! : neighbour.matches.at(-1)!);
}

/**
 * The first match of the set `delta` sets away from the selected one (clamped to the list):
 * the next or previous set, or a whole row in the grid.
 */
export function stepSet(
  results: BeatmapResults,
  selection: Selection | null,
  delta: number,
): Selection | null {
  const count = results.sets.length;
  if (count === 0) return null;
  const current = selection === null ? -1 : setIndexOf(results, selection.setId);
  const target = current < 0 ? 0 : Math.min(count - 1, Math.max(0, current + delta));
  if (target === current && selection !== null) return selection;
  return firstOf(results.sets[target]!);
}

/** The replay `delta` rows away from `id` in `replays` (the first one when `id` is not listed). */
export function stepReplay(
  replays: readonly IndexedReplay[],
  id: string | null,
  delta: number,
): string | null {
  if (replays.length === 0) return null;
  const index = id === null ? -1 : replays.findIndex((replay) => replay.id === id);
  if (index < 0) return replays[0]!.id;
  return replays[Math.min(replays.length - 1, Math.max(0, index + delta))]!.id;
}

/** The replays tab's selection once its results changed: kept while listed, else the first. */
export function reconcileReplay(
  replays: readonly IndexedReplay[],
  id: string | null,
): string | null {
  if (id !== null && replays.some((replay) => replay.id === id)) return id;
  return replays[0]?.id ?? null;
}

// ---- Counts ---------------------------------------------------------------------------------

/**
 * The count in the list's header: `41 sets · 252 difficulties · 26 replays`, or while
 * filtering `3 of 41 sets · 9 of 252 difficulties match`.
 */
export function beatmapCountText(
  results: BeatmapResults,
  totals: {
    readonly sets: number;
    readonly difficulties: number;
    /** Null while the replays are still being read: they are left out of the count. */
    readonly replays: number | null;
  },
): string {
  if (!results.filtered) {
    const sets = `${plural(totals.sets, 'set')} · ${plural(totals.difficulties, 'difficulty', 'difficulties')}`;
    return totals.replays === null ? sets : `${sets} · ${plural(totals.replays, 'replay')}`;
  }
  return `${formatCount(results.sets.length)} of ${plural(totals.sets, 'set')} · ${formatCount(results.matchedDifficulties)} of ${formatCount(totals.difficulties)} difficulties match`;
}

/** What stands where the replays are not read yet (see {@link readingFirstTime}). */
export const READING_REPLAYS = 'Reading replays…';

/** `26 replays`, or while filtering `3 of 26 replays`. */
export function replayCountText(
  shown: number,
  total: number,
  filtered: boolean,
  reading = false,
): string {
  if (reading && total === 0) return READING_REPLAYS;
  return filtered ? `${formatCount(shown)} of ${plural(total, 'replay')}` : plural(total, 'replay');
}

/**
 * Whether a source is being read for the first time: it has no index yet, so what is listed of
 * it may be only the sets found so far, and its replays are not read yet. Also true while the
 * state of the sources is not known yet.
 */
export function readingFirstTime(statuses: readonly LocalSourceStatus[] | null): boolean {
  // Unknown until the sources have reported: the lists may be partial then too.
  return (
    statuses === null ||
    statuses.some((status) => status.state === 'scanning' && status.scannedAt === null)
  );
}
