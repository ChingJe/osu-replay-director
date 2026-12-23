import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import { buildIndex } from '../src/library/library-index.ts';
import { DEFAULT_BEATMAP_SORT, queryBeatmaps } from '../src/library/query.ts';
import { DEFAULT_LIBRARY_PREFS } from '../src/prefs/library-prefs.ts';
import {
  beatmapCountText,
  conditionChips,
  initialState,
  libraryPrefsOf,
  withLibrarySettings,
  rangeFromSlider,
  rangeLabel,
  readingFirstTime,
  reconcileReplay,
  reconcileSelection,
  replayCountText,
  selectedDifficulty,
  showingProjects,
  sliderPositions,
  stepDifficulty,
  stepReplay,
  stepSet,
  toggleModFilter,
  withFilter,
  withRange,
  withScroll,
  withSearch,
  withoutCondition,
  withoutFilters,
} from '../src/shell/screen/library-state.ts';
import { beatmapSet, md5, replay } from './library-fixtures.ts';

const NOW = Date.UTC(2026, 9, 22);

/** Three sets: A (Easy 2★, Hard 5★), B (Normal 3★), C (Insane 6★). */
function library() {
  const sets = [
    beatmapSet({ id: 'imported:a', title: 'Alpha' }, [
      { version: 'Easy', md5: md5('a-easy'), starRating: 2, ar: 5 },
      { version: 'Hard', md5: md5('a-hard'), starRating: 5, ar: 8 },
    ]),
    beatmapSet({ id: 'imported:b', title: 'Beta' }, [
      { version: 'Normal', md5: md5('b-normal'), starRating: 3, ar: 6 },
    ]),
    beatmapSet({ id: 'imported:c', title: 'Gamma' }, [
      { version: 'Insane', md5: md5('c-insane'), starRating: 6, ar: 9 },
    ]),
  ];
  const replays = [
    replay({ id: 'imported:r1', beatmapMd5: md5('a-hard'), timestamp: NOW - 1000 }),
    replay({ id: 'imported:r2', beatmapMd5: md5('c-insane'), timestamp: NOW - 2000 }),
  ];
  return buildIndex(sets, replays);
}

const index = library();
const query = (filter = EMPTY_FILTER) => queryBeatmaps(index, filter, DEFAULT_BEATMAP_SORT, NOW);

describe('the screen state and the prefs', () => {
  it('starts from the remembered prefs, with the conditions in the search box', () => {
    const filter = withRange(EMPTY_FILTER, 'ar', {
      min: { value: 9, inclusive: false },
      max: null,
    });
    const state = initialState({ ...DEFAULT_LIBRARY_PREFS, tab: 'replays', filter });
    expect(state.tab).toBe('replays');
    expect(state.search).toBe('ar>9');
    expect(state.scroll).toEqual({ beatmaps: 0, replays: 0, projects: 0 });
  });

  it('opens on the Projects tab with the search box empty, whatever was typed in it', () => {
    const typed = withSearch(initialState(DEFAULT_LIBRARY_PREFS), 'alpha ar>=8');
    const state = showingProjects(typed);
    expect(state.tab).toBe('projects');
    expect(state.search).toBe('');
    expect(state.filter.text).toBe('');
    expect(state.filter.ranges.ar.min).toBeNull();
  });

  it('remembers everything but the free text of the search box', () => {
    const state = withSearch(initialState(DEFAULT_LIBRARY_PREFS), 'alpha ar>=8');
    expect(state.filter.text).toBe('alpha');
    const prefs = libraryPrefsOf(
      { ...state, selection: { setId: 'imported:a', md5: md5('a-hard') } },
      { confirmDelete: false, importBeatmapVideos: true, askBeatmapVideos: false },
    );
    expect(prefs.filter.text).toBe('');
    expect(prefs.filter.ranges.ar.min).toEqual({ value: 8, inclusive: true });
    expect(prefs.selection).toEqual({ setId: 'imported:a', md5: md5('a-hard') });
    expect(prefs.confirmDelete).toBe(false);
    expect(prefs.importBeatmapVideos).toBe(true);
    expect(prefs.askBeatmapVideos).toBe(false);
  });

  it('takes what the settings page changes of the library, and keeps the screen’s own part', () => {
    const own = { ...DEFAULT_LIBRARY_PREFS, tab: 'projects' as const };
    for (const confirmDelete of [false, true]) {
      const changed = {
        ...DEFAULT_LIBRARY_PREFS,
        confirmDelete,
        importBeatmapVideos: true,
        askBeatmapVideos: false,
      };
      expect(withLibrarySettings({ ...own, confirmDelete: !confirmDelete }, changed)).toEqual({
        ...changed,
        tab: 'projects',
      });
    }
  });

  it('keeps the scroll position of each tab apart', () => {
    let state = initialState(DEFAULT_LIBRARY_PREFS);
    state = withScroll(state, 'beatmaps', 640);
    state = withScroll(state, 'replays', 80);
    expect(state.scroll).toEqual({ beatmaps: 640, replays: 80, projects: 0 });
    expect(withScroll(state, 'replays', 80)).toBe(state);
    expect(withScroll(state, 'beatmaps', -5).scroll.beatmaps).toBe(0);
  });
});

describe('the search box, the panel and the chips', () => {
  it('parses what is typed into the filter, keeping the box as typed', () => {
    const state = withSearch(initialState(DEFAULT_LIBRARY_PREFS), 'gamma  stars>5.5 diff="hard ro');
    expect(state.search).toBe('gamma  stars>5.5 diff="hard ro');
    expect(state.filter.text).toBe('gamma');
    expect(state.filter.ranges.stars).toEqual({ min: { value: 5.5, inclusive: false }, max: null });
    expect(state.filter.difficultyName).toBe('hard ro');
  });

  it('writes the box again when the panel changes the filter', () => {
    const typed = withSearch(initialState(DEFAULT_LIBRARY_PREFS), 'gamma ar>9');
    const panel = withFilter(typed, withRange(typed.filter, 'cs', rangeFromSlider('cs', 3, 5)));
    expect(panel.search).toBe('gamma ar>9 cs>=3 cs<=5');
    // And typing it back gives the same filter.
    expect(withSearch(panel, panel.search).filter).toEqual(panel.filter);
  });

  it('removes a chip from the filter and from the box', () => {
    let state = withSearch(initialState(DEFAULT_LIBRARY_PREFS), 'gamma ar>9 od=8');
    state = withFilter(state, { ...state.filter, sources: ['stable'], date: 'd30' });
    expect(conditionChips(state.filter, 'beatmaps').map((chip) => chip.id)).toEqual([
      'range:ar',
      'range:od',
      'sources',
      'date',
    ]);
    state = withoutCondition(state, 'range:ar');
    expect(state.search).toBe('gamma od=8');
    expect(state.filter.sources).toEqual(['stable']);
    state = withoutFilters(state);
    expect(state.search).toBe('');
    expect(state.filter).toEqual(EMPTY_FILTER);
  });

  it('labels the chips', () => {
    const filter = {
      ...withRange(withRange(EMPTY_FILTER, 'stars', rangeFromSlider('stars', 6, 7.5)), 'length', {
        min: null,
        max: { value: 120, inclusive: false },
      }),
      difficultyName: 'insane',
      sources: ['stable', 'imported'] as const,
      mods: ['HR', 'HD', 'DT'] as const,
      player: 'player one',
      date: 'd7' as const,
    };
    expect(conditionChips(filter, 'replays').map((chip) => chip.label)).toEqual([
      'Stars 6–7.5',
      'Length < 2:00',
      'Name: “insane”',
      'Source: stable, Imported',
      'Played: last 7 days',
      'Mods: HD + DT + HR',
      'Player: player one',
    ]);
    // The beatmaps tab has no mods or player chips, and says "Added".
    expect(conditionChips(filter, 'beatmaps').map((chip) => chip.label)).toContain(
      'Added: last 7 days',
    );
    expect(
      rangeLabel('ar', { min: { value: 9, inclusive: true }, max: { value: 9, inclusive: true } }),
    ).toBe('= 9');
    expect(rangeLabel('ar', { min: null, max: null })).toBe('Any');
  });

  it('turns slider positions into ranges, the ends meaning no bound', () => {
    expect(rangeFromSlider('stars', 0, 10)).toEqual({ min: null, max: null });
    expect(rangeFromSlider('ar', 9.3000001, 10)).toEqual({
      min: { value: 9.3, inclusive: true },
      max: null,
    });
    // Crossed thumbs give the same range.
    expect(rangeFromSlider('cs', 6, 3)).toEqual(rangeFromSlider('cs', 3, 6));
    expect(rangeFromSlider('od', 0.30000000000000004, 10).min?.value).toBe(0.3);
    // A bound beyond the slider (typed: bpm>400) puts the thumb at the end.
    expect(sliderPositions('bpm', { min: { value: 400, inclusive: false }, max: null })).toEqual([
      300, 300,
    ]);
  });

  it('keeps NM on its own among the mods', () => {
    expect(toggleModFilter([], 'HD')).toEqual(['HD']);
    expect(toggleModFilter(['HD'], 'DT')).toEqual(['HD', 'DT']);
    expect(toggleModFilter(['HD', 'DT'], 'NM')).toEqual(['NM']);
    expect(toggleModFilter(['NM'], 'HR')).toEqual(['HR']);
    expect(toggleModFilter(['NM'], 'NM')).toEqual([]);
    expect(toggleModFilter(['HD', 'DT'], 'HD')).toEqual(['DT']);
  });
});

describe('the selection', () => {
  const all = query();
  const hardOnly = query(withRange(EMPTY_FILTER, 'stars', rangeFromSlider('stars', 4, 10)));

  it('selects the first listed set when nothing (or something gone) is selected', () => {
    expect(reconcileSelection(all, null, false)).toEqual({
      setId: 'imported:a',
      md5: md5('a-easy'),
    });
    expect(reconcileSelection(all, { setId: 'imported:gone', md5: md5('x') }, true)).toEqual({
      setId: 'imported:a',
      md5: md5('a-easy'),
    });
    expect(reconcileSelection(query({ ...EMPTY_FILTER, text: 'nothing' }), null, true)).toBeNull();
  });

  it('moves off a difficulty that no longer matches only when the filter changed', () => {
    const easy = { setId: 'imported:a', md5: md5('a-easy') };
    // Alpha is still listed (its Hard matches); Easy no longer does.
    expect(reconcileSelection(hardOnly, easy, true)).toEqual({
      setId: 'imported:a',
      md5: md5('a-hard'),
    });
    // Listed again (for example after an import), a dimmed difficulty the user picked stays.
    expect(reconcileSelection(hardOnly, easy, false)).toBe(easy);
    expect(selectedDifficulty(hardOnly, easy)?.info.version).toBe('Easy');
    // Beta does not match at all: the first listed set takes over.
    expect(
      reconcileSelection(hardOnly, { setId: 'imported:b', md5: md5('b-normal') }, false),
    ).toEqual({
      setId: 'imported:a',
      md5: md5('a-hard'),
    });
  });

  it('steps through the matching difficulties into the next sets, stopping at the ends', () => {
    let selection = reconcileSelection(all, null, false);
    const seen = [selection!.md5];
    for (let i = 0; i < 5; i++) {
      selection = stepDifficulty(all, selection, 1);
      seen.push(selection!.md5);
    }
    expect(seen).toEqual([
      md5('a-easy'),
      md5('a-hard'),
      md5('b-normal'),
      md5('c-insane'),
      md5('c-insane'),
      md5('c-insane'),
    ]);
    expect(stepDifficulty(all, { setId: 'imported:b', md5: md5('b-normal') }, -1)).toEqual({
      setId: 'imported:a',
      md5: md5('a-hard'),
    });
    // From a dimmed difficulty the step starts at its set's matches.
    expect(stepDifficulty(hardOnly, { setId: 'imported:a', md5: md5('a-easy') }, 1)).toEqual({
      setId: 'imported:a',
      md5: md5('a-hard'),
    });
  });

  it('steps from set to set, by rows in the grid', () => {
    const first = { setId: 'imported:a', md5: md5('a-hard') };
    expect(stepSet(all, first, 1)).toEqual({ setId: 'imported:b', md5: md5('b-normal') });
    expect(stepSet(all, first, 2)?.setId).toBe('imported:c');
    expect(stepSet(all, first, 10)?.setId).toBe('imported:c');
    expect(stepSet(all, first, -1)).toBe(first);
    expect(stepSet(all, null, 1)?.setId).toBe('imported:a');
  });

  it('keeps the selected replay while it is listed', () => {
    const replays = index.replays;
    expect(reconcileReplay(replays, 'imported:r2')).toBe('imported:r2');
    expect(reconcileReplay(replays, 'imported:gone')).toBe('imported:r1');
    expect(reconcileReplay([], 'imported:r1')).toBeNull();
    expect(stepReplay(replays, 'imported:r1', 1)).toBe('imported:r2');
    expect(stepReplay(replays, 'imported:r2', 1)).toBe('imported:r2');
    expect(stepReplay(replays, null, 1)).toBe('imported:r1');
  });
});

describe('the counts', () => {
  it('says how many sets, difficulties and replays, and how many match', () => {
    const totals = { sets: 3, difficulties: 4, replays: 2 };
    expect(beatmapCountText(query(), totals)).toBe('3 sets · 4 difficulties · 2 replays');
    expect(
      beatmapCountText(
        query(withRange(EMPTY_FILTER, 'stars', rangeFromSlider('stars', 4, 10))),
        totals,
      ),
    ).toBe('2 of 3 sets · 2 of 4 difficulties match');
    expect(beatmapCountText(query(), { sets: 1, difficulties: 1, replays: 1 })).toBe(
      '1 set · 1 difficulty · 1 replay',
    );
    // Without the replays still being read, their count is left out.
    expect(beatmapCountText(query(), { sets: 3, difficulties: 4, replays: null })).toBe(
      '3 sets · 4 difficulties',
    );
    expect(replayCountText(0, 0, false, true)).toBe('Reading replays…');
    expect(replayCountText(1, 2, true, true)).toBe('1 of 2 replays');
    expect(replayCountText(1, 2, true)).toBe('1 of 2 replays');
    expect(replayCountText(1_500, 1_500, false)).toBe('1,500 replays');
  });
});

describe('reading a source for the first time', () => {
  const status = (state: string, scannedAt: number | null) =>
    ({ source: 'stable', mode: 'auto', path: '/x', state, scannedAt, counts: {} }) as never;

  it('is true while a source with no index yet scans, or the sources are not known', () => {
    expect(readingFirstTime(null)).toBe(true);
    expect(readingFirstTime([status('scanning', null)])).toBe(true);
    expect(readingFirstTime([status('ready', 5), status('scanning', null)])).toBe(true);
  });

  it('is false once every source has an index or is not scanning', () => {
    expect(readingFirstTime([])).toBe(false);
    expect(readingFirstTime([status('scanning', 5)])).toBe(false);
    expect(readingFirstTime([status('ready', 5), status('error', null)])).toBe(false);
  });
});
