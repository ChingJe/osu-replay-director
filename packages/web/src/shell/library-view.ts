/**
 * The library screen: every beatmap set and replay of every source (imported, and the local
 * osu! stable and lazer folders), in two tabs. The beatmaps tab lists the sets (as rows,
 * banners or a grid, the user's list style) beside the selected set's detail panel; the replays
 * tab is a table of every replay beside the selected one's panel. One filter serves both: the
 * search box (free text and `key>value` conditions), the floating filter panel and the
 * condition chips under the search bar edit it.
 *
 * The top bar also holds the import menu (files can also be dropped anywhere on the window),
 * Rescan, the manual and the settings (the gear; they open over the screen, which gets the
 * changes at once through `MountedLibrary.setPrefs`); with the osu! API, a pasted score link
 * downloads its replay. The lists follow the library: they are listed again whenever the main
 * process announces `library.changed`. With no osu! found and nothing imported, a welcome
 * with ways to start replaces the lists.
 */

import type { ImportResult, LibraryLocation, LocalSourceStatus } from '@ord/core';
import { el } from '../dom.ts';
import { createQueuePanel } from '../export-ui/queue-panel.ts';
import { openSettings } from '../settings/settings-screen.ts';
import type { LibraryAction } from '../help/shortcuts.ts';
import { beatmapSetFileUrl } from '../library/files.ts';
import { activeConditions } from '../library/filter.ts';
import { BEATMAP_SORT_KEYS, queryBeatmaps, queryReplays } from '../library/query.ts';
import type { BeatmapResults, BeatmapSortKey, ReplayResults } from '../library/query.ts';
import { call, onEvent, onLibraryChanged } from '../ipc.ts';
import { buildIndex } from '../library/library-index.ts';
import type { IndexedDifficulty, IndexedReplay, LibraryIndex } from '../library/library-index.ts';
import { DEFAULT_PREFS } from '../prefs.ts';
import type { AutoSettings, Prefs } from '../prefs.ts';
import { currentBackdrop } from '../ui/appearance.ts';
import { createBackdrop } from '../ui/backdrop.ts';
import { helpButton } from '../help/help-button.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { showToast } from '../ui/toast.ts';
import { DetailPanel } from './detail-panel.ts';
import { ItemActions } from './item-actions.ts';
import { LibraryOnline } from './library-online.ts';
import { TopBar } from './top-bar.ts';
import { listenFileDrops, listenLibraryKeys } from './library-input.ts';
import { DifficultyLoader } from './difficulty-loader.ts';
import { ConditionChips, FilterPanel } from './filter-panel.ts';
import { pickSkin } from './library-model.ts';
import {
  beatmapCountText,
  initialState,
  libraryPrefsOf,
  reconcileReplay,
  reconcileSelection,
  replayCountText,
  selectedDifficulty,
  setIndexOf,
  stepDifficulty,
  stepReplay,
  stepSet,
  withFilter,
  withScroll,
  withSearch,
  withoutCondition,
  withoutFilters,
} from './library-state.ts';
import type { ScreenState, Selection } from './library-state.ts';
import { describeError, importSummary, performanceText } from '../messages.ts';
import { onboarding } from './onboarding.ts';
import { PreviewPlayer } from './preview-audio.ts';
import { ReplaysTab } from './replays-tab.ts';
import { SetList, difficultyBackgroundUrl } from './set-list.ts';
import { showsOnboarding } from './source-model.ts';
import { SourcesBar } from './sources-bar.ts';

interface PlayRequest {
  readonly setId: string;
  /** `.osu` file name inside the set folder. */
  readonly filename: string;
  /** "Artist - Title [Version]", for the playback's title while it loads. */
  readonly title: string;
  /** The replay to play; null plays Auto. */
  readonly replay: IndexedReplay['info'] | null;
}

/** Where the user was on the screen, to come back to after a playback: its whole state. */
export type LibraryPosition = ScreenState;

export interface LibraryViewOptions {
  readonly prefs: Prefs;
  /** Where the user was when the screen was last shown; null the first time. */
  readonly position: LibraryPosition | null;
  /** The screen is taken down (a playback starts): where the user was, to give back later. */
  onLeave(position: LibraryPosition): void;
  onPrefsChange(prefs: Prefs): void;
  onPlay(request: PlayRequest): void;
}

const SORT_LABELS: Readonly<Record<BeatmapSortKey, string>> = {
  title: 'Title',
  artist: 'Artist',
  stars: 'Stars',
  added: 'Date added',
  played: 'Last played',
  replays: 'Replays',
};

/** How long the prefs wait for more changes before they are saved, ms. */
const SAVE_DELAY_MS = 400;

/** The library screen on the page. */
export interface MountedLibrary {
  /** Takes it down. */
  dispose(): void;
  /** The prefs were changed elsewhere (the settings): shown at once. */
  setPrefs(prefs: Prefs): void;
  /** The library is about to move: the screen stops reading its files. */
  prepareMove(): void;
  /** The move ended (`location` is the new one, null when it failed): the lists are read again. */
  moved(location: LibraryLocation | null): void;
}

/** Mounts the library screen into `root`. */
export function mountLibrary(root: HTMLElement, options: LibraryViewOptions): MountedLibrary {
  const lifetime = new AbortController();
  let prefs: Prefs = { ...options.prefs };
  let state: ScreenState = options.position ?? initialState(prefs.library);
  let index: LibraryIndex = buildIndex([], []);
  let beatmaps: BeatmapResults = queryBeatmaps(index, state.filter, state.beatmapSort, Date.now());
  let replays: ReplayResults = queryReplays(index, state.filter, state.replaySort, Date.now());
  let statuses: readonly LocalSourceStatus[] | null = null;
  let listed = false;
  let disposed = false;
  let moving = false;
  /** Numbers the refreshes in the order they start; only the latest one is shown. */
  let refreshesStarted = 0;
  let refreshShown = 0;
  /** A beatmap set just imported, to select as soon as a refresh lists it. */
  let pendingSetId: string | null = null;
  let saveTimer = 0;

  const savePrefs = (): void => {
    window.clearTimeout(saveTimer);
    saveTimer = 0;
    prefs = { ...prefs, library: libraryPrefsOf(state, prefs.library.confirmDelete) };
    options.onPrefsChange(prefs);
  };
  const scheduleSave = (): void => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(savePrefs, SAVE_DELAY_MS);
  };
  const update = (patch: Partial<Prefs>): void => {
    prefs = { ...prefs, ...patch };
    options.onPrefsChange(prefs);
  };

  function reportError(error: unknown): void {
    if (disposed) return;
    console.error(error);
    showToast(describeError(error), 'error');
  }

  // ---- Parts -------------------------------------------------------------------------------

  const preview = new PreviewPlayer({
    volume: () => prefs.volume,
    onChange: (playing) => detail.setPreviewPlaying(playing),
    onError: () => {},
  });
  const loader = new DifficultyLoader();
  const actions = new ItemActions({
    confirmDelete: () => prefs.library.confirmDelete,
    stopConfirming: () => {
      prefs = { ...prefs, library: { ...prefs.library, confirmDelete: false } };
      savePrefs();
    },
    findSet: (id) => index.sets.find((set) => set.id === id),
    // The preview plays a set's audio file: stopped first, it does not keep the file open (on
    // Windows that would keep the set from moving to the trash) or play on after the delete.
    beforeDelete: (item) => {
      if (item.kind === 'songs') preview.stop();
    },
    onError: reportError,
  });
  const replayActions = { replayMenu: (replay: IndexedReplay) => actions.replayMenu(replay) };
  const online = new LibraryOnline({
    replays: () => index.replays,
    showReplay: (replay) => {
      setTab('replays');
      selectReplay(replay.id);
    },
    play: (difficulty, replay) => play(difficulty, replay),
    onApiChange: () => {
      detail.refreshOnline();
      replaysTab.refreshPanel();
      welcome.replaceChildren();
      renderBody();
    },
  });
  const detail = new DetailPanel({
    preview,
    loader,
    leaderboard: online.leaderboard,
    ...replayActions,
    auto: () => prefs.auto,
    onSelect: (selection) => select(selection, { reveal: true }),
    onPlay: (difficulty, replay) => play(difficulty, replay),
    onAutoChange: (auto: AutoSettings) => {
      update({ auto });
      detail.refreshAuto();
    },
    setMenu: (match) => actions.setMenu(match.set.id),
  });

  const listElement = el('div', {
    class: 'library-list',
    attrs: {
      id: 'beatmap-sets',
      role: 'listbox',
      'aria-label': 'Beatmaps',
      'data-state': 'loading',
      tabindex: '0',
    },
  });
  const setList = new SetList({
    element: listElement,
    onSelect: (setId) => selectSet(setId),
    onPlay: (setId) => {
      selectSet(setId);
      play();
    },
    onScroll: (scrollTop) => {
      state = withScroll(state, 'beatmaps', scrollTop);
    },
  });
  const replaysTab = new ReplaysTab({
    ...replayActions,
    lookup: online.lookup,
    onSelect: (id) => selectReplay(id),
    onPlay: (replay) => playReplay(replay),
    onSort: (replaySort) => {
      state = { ...state, replaySort };
      recompute(false);
      scheduleSave();
    },
    onScroll: (scrollTop) => {
      state = withScroll(state, 'replays', scrollTop);
    },
  });

  const sourcesBar: SourcesBar = new SourcesBar({
    onStatuses(next) {
      const was = showsOnboarding(
        statuses,
        index.sets.map((set) => set.info),
        index.replays.map((r) => r.info),
      );
      statuses = next;
      const now = showsOnboarding(
        statuses,
        index.sets.map((set) => set.info),
        index.replays.map((r) => r.info),
      );
      if (now !== was) renderBody();
    },
    onError: (error) => reportError(error),
  });

  const pickFiles = (): void => {
    void (async () => importPaths(await call('dialog.openImportFiles', {})))().catch(reportError);
  };
  const queuePanel = createQueuePanel();
  const topBar = new TopBar({
    rescan: sourcesBar.rescanGroup,
    queue: queuePanel.button,
    onTab: (tab) => setTab(tab),
    onSearch: (text) => {
      state = withSearch(state, text);
      recompute(true);
      scheduleSave();
    },
    onPickFiles: pickFiles,
    onSettings: () => openSettings(),
    onScoreLink: () => online.openScoreLink(),
    apiUsable: () => online.api.usable,
  });
  const { filterButton, searchInput } = topBar;

  const chips = new ConditionChips({
    onRemove: (id) => {
      state = withoutCondition(state, id);
      searchInput.value = state.search;
      recompute(true);
      scheduleSave();
    },
    onClear: () => clearFilters(),
    onOpen: () => filterPanel.open(),
  });
  const filterPanel = new FilterPanel({
    button: filterButton,
    onChange: (filter) => {
      state = withFilter(state, filter);
      searchInput.value = state.search;
      recompute(true);
      scheduleSave();
    },
    onReset: () => clearFilters(),
    onToggle: (open) => filterButton.setAttribute('aria-expanded', String(open)),
  });
  filterButton.addEventListener('click', () => {
    filterPanel.update(state.filter, state.tab, index);
    filterPanel.toggle();
  });

  /** The background computation of star ratings and pp, while it runs. */
  const ppText = el('span', {
    class: 'scan-text',
    attrs: { id: 'pp-progress', 'data-state': 'idle', 'aria-live': 'polite' },
  });
  // The list's header: sort, count, scan text and the read-only legend.
  const sortSelect = new Select<BeatmapSortKey>({
    label: 'Sort by',
    prefix: 'Sort',
    name: 'sort',
    small: true,
    options: BEATMAP_SORT_KEYS.map((key) => ({ value: key, label: SORT_LABELS[key] })),
    value: state.beatmapSort.key,
    onChange: (key) => {
      const direction = key === 'title' || key === 'artist' ? 'asc' : 'desc';
      state = { ...state, beatmapSort: { key, direction } };
      recompute(false);
      setList.revealSelection();
      scheduleSave();
    },
  });
  const directionButton = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'data-action': 'sort-direction' },
  });
  directionButton.append(icon('arrow-up-down'));
  directionButton.addEventListener('click', () => {
    const { key, direction } = state.beatmapSort;
    state = { ...state, beatmapSort: { key, direction: direction === 'asc' ? 'desc' : 'asc' } };
    recompute(false);
    setList.revealSelection();
    scheduleSave();
  });
  const countText = el('span', { class: 'list-count', attrs: { id: 'set-count' } });
  const legend = el('span', { class: 'lock-legend' }, [
    icon('lock'),
    '= from osu! folder, read-only',
    helpButton('lock'),
  ]);
  const listHead = el('div', { class: 'list-head' }, [
    el('span', { class: 'list-head__sort' }, [sortSelect.element, directionButton]),
    countText,
    sourcesBar.scanLabel,
    ppText,
    el('span', { class: 'toolbar__spacer' }),
    legend,
  ]);
  const emptyNote = el('div', { class: 'list-empty', attrs: { hidden: '' } });
  const listColumn = el('section', { class: 'list-col', attrs: { 'aria-label': 'Beatmap sets' } }, [
    listHead,
    listElement,
    emptyNote,
  ]);
  const beatmapsView = el('div', { class: 'beatmaps-view' }, [listColumn, detail.element]);
  const replaysCount = el('span', { class: 'list-count', attrs: { id: 'replay-count' } });
  const replaysHead = el('div', { class: 'list-head' }, [
    replaysCount,
    el('span', { class: 'toolbar__spacer' }),
    legend.cloneNode(true) as HTMLElement,
  ]);
  // The cloned legend's "?" is not a working button: give it a fresh one.
  replaysHead.querySelector('.lock-legend .help')?.replaceWith(helpButton('lock'));
  const replaysView = el('div', { class: 'replays-col' }, [replaysHead, replaysTab.element]);
  const body = el('main', { class: 'library-body', attrs: { 'data-tab': state.tab } }, [
    beatmapsView,
    replaysView,
    filterPanel.element,
  ]);
  const welcome = el('div', { class: 'library-welcome', attrs: { hidden: '' } });
  const footer = el('footer', { class: 'library-footer faint', attrs: { id: 'app-info' } });
  const dropzone = el('div', { class: 'drop-overlay', attrs: { 'aria-hidden': 'true' } }, [
    el('div', { class: 'drop-overlay__box' }, [
      icon('download'),
      el('b', { text: 'Drop to import' }),
      el('span', { text: '.osz beatmap sets · .osk skins · .osr replays' }),
    ]),
  ]);
  const screen = el('div', { class: 'library has-backdrop' }, [
    el('header', { class: 'library-top' }, [topBar.element, chips.element, sourcesBar.scanLine]),
    body,
    footer,
    dropzone,
  ]);
  root.replaceChildren(screen);
  const backdrop = createBackdrop(screen, currentBackdrop(prefs.appearance));
  searchInput.value = state.search;

  // ---- Data ----------------------------------------------------------------------------------

  async function refresh(): Promise<void> {
    if (moving) return;
    const number = ++refreshesStarted;
    const [nextSets, nextSkins, nextReplays] = await Promise.all([
      call('library.listBeatmapSets', {}),
      call('library.listSkins', {}),
      call('library.listReplays', {}),
    ]);
    // A refresh that started later shows newer lists.
    if (disposed || number !== refreshesStarted) return;
    refreshShown = number;
    index = buildIndex(nextSets, nextReplays);
    const skinId = pickSkin(nextSkins, prefs.skinId, DEFAULT_PREFS.skinId);
    if (skinId !== null && skinId !== prefs.skinId) update({ skinId });
    const firstShow = !listed;
    listed = true;
    recompute(false);
    if (pendingSetId !== null && setIndexOf(beatmaps, pendingSetId) >= 0) {
      selectSet(pendingSetId);
      pendingSetId = null;
    }
    online.listed();
    if (firstShow) {
      // Measured as laid out now (the window may have changed size meanwhile).
      setList.list.relayout();
      replaysTab.relayout();
      setList.list.scrollTop = state.scroll.beatmaps;
      replaysTab.scrollTop = state.scroll.replays;
      // Shown, should the list have changed meanwhile.
      if (state.tab === 'beatmaps') setList.revealSelection(true);
      else replaysTab.revealSelection();
    }
  }

  async function importPaths(paths: string[]): Promise<void> {
    if (paths.length === 0 || moving) return;
    const refreshesBefore = refreshesStarted;
    const results: ImportResult[] = await call('library.import', { paths });
    if (disposed) return;
    for (const message of importSummary(results)) showToast(message.text, message.kind);
    // The main process announces the change, and the refresh that follows selects the new
    // set. When that refresh has already been shown, select it now.
    const firstSet = results.find((result) => result.ok && result.type === 'beatmapset');
    if (!firstSet?.ok) return;
    if (refreshShown > refreshesBefore && setIndexOf(beatmaps, firstSet.id) >= 0)
      selectSet(firstSet.id);
    else pendingSetId = firstSet.id;
  }

  /**
   * Filters and sorts again and shows the results. `strict` (the filter changed) moves the
   * selection off a difficulty that no longer matches.
   */
  function recompute(strict: boolean): void {
    const now = Date.now();
    beatmaps = queryBeatmaps(index, state.filter, state.beatmapSort, now);
    replays = queryReplays(index, state.filter, state.replaySort, now);
    state = {
      ...state,
      selection: reconcileSelection(beatmaps, state.selection, strict),
      replayId: reconcileReplay(replays.replays, state.replayId),
    };
    render();
  }

  function render(): void {
    body.dataset.tab = state.tab;
    topBar.setTab(state.tab);
    chips.update(state.filter, state.tab);
    topBar.setFilterCount(activeConditions(state.filter, state.tab).length);
    filterPanel.update(state.filter, state.tab, index);
    sortSelect.setValue(state.beatmapSort.key);
    directionButton.setAttribute(
      'aria-label',
      state.beatmapSort.direction === 'asc'
        ? 'Ascending: click for descending'
        : 'Descending: click for ascending',
    );
    directionButton.dataset.direction = state.beatmapSort.direction;

    const difficultyTotal = index.difficulties.size;
    countText.textContent = beatmapCountText(beatmaps, {
      sets: index.sets.length,
      difficulties: difficultyTotal,
      replays: index.replays.length,
    });
    replaysCount.textContent = replayCountText(
      replays.replays.length,
      index.replays.length,
      replays.filtered,
    );
    setList.setSets(beatmaps.sets, beatmaps.filtered);
    setList.setSelection(state.selection);
    replaysTab.show(replays, state.replaySort, state.replayId);
    listElement.dataset.state = listed ? 'ready' : 'loading';
    renderEmpty();
    renderDetail();
    renderBody();
  }

  function renderEmpty(): void {
    const hasSets = index.sets.length > 0;
    if (!listed || beatmaps.sets.length > 0) {
      emptyNote.hidden = true;
      return;
    }
    emptyNote.hidden = false;
    if (hasSets) {
      const clear = el('button', {
        class: 'btn btn--sm',
        text: 'Clear filters',
        attrs: { type: 'button', 'data-action': 'clear-filters' },
      });
      clear.addEventListener('click', () => clearFilters());
      emptyNote.replaceChildren(
        el('b', { text: 'No beatmaps match the filters' }),
        el('span', { text: 'Remove a condition, or clear them all.' }),
        clear,
      );
    } else {
      const choose = el('button', { class: 'btn btn--sm', attrs: { type: 'button' } }, [
        icon('upload'),
        'Choose files…',
      ]);
      choose.addEventListener('click', pickFiles);
      emptyNote.replaceChildren(
        el('div', { class: 'empty__icon' }, [icon('music')]),
        el('b', { text: 'No beatmaps yet' }),
        el('span', {
          text: 'Import .osz beatmap sets and .osk skins, or drop them anywhere on this window.',
        }),
        choose,
      );
    }
  }

  function renderDetail(): void {
    const difficulty = selectedDifficulty(beatmaps, state.selection);
    const match =
      difficulty === null ? null : (beatmaps.sets[setIndexOf(beatmaps, difficulty.setId)] ?? null);
    detail.show(match, difficulty, beatmaps.filtered);
    const url =
      state.tab === 'replays'
        ? replayBackground()
        : difficulty === null || match === null
          ? null
          : difficultyBackgroundUrl(match.set, difficulty);
    backdrop.setImage(url);
    const audio = difficulty?.info.audio ?? null;
    preview.follow(
      difficulty === null || audio === null ? null : beatmapSetFileUrl(difficulty.setId, audio),
      difficulty?.info.previewTime ?? -1,
    );
  }

  function replayBackground(): string | null {
    const replay = replays.replays.find((entry) => entry.id === state.replayId);
    const difficulty = replay?.difficulty ?? null;
    return difficulty === null || difficulty.info.background === null
      ? null
      : backgroundUrl(difficulty);
  }

  function renderBody(): void {
    const greet = showsOnboarding(
      statuses,
      index.sets.map((set) => set.info),
      index.replays.map((r) => r.info),
    );
    // The welcome takes the list's place (and the whole width).
    welcome.hidden = !greet;
    beatmapsView.classList.toggle('is-welcome', greet);
    if (greet && !body.contains(welcome)) listElement.prepend(welcome);
    if (greet) emptyNote.hidden = true;
    if (greet && welcome.childElementCount === 0) {
      welcome.replaceChildren(
        onboarding({
          onPickFiles: pickFiles,
          onScoreLink: () => online.openScoreLink(),
          apiUsable: online.api.usable,
          onLocateOsu: () => openSettings('folders'),
        }),
      );
    }
  }

  // ---- Selection and playing -----------------------------------------------------------------

  function select(selection: Selection | null, { reveal }: { reveal: boolean }): void {
    state = { ...state, selection };
    setList.setSelection(selection);
    renderDetail();
    if (reveal) setList.revealSelection();
    scheduleSave();
  }

  function selectSet(setId: string): void {
    const match = beatmaps.sets[setIndexOf(beatmaps, setId)];
    if (match === undefined) return;
    if (state.selection?.setId === setId) return;
    select({ setId, md5: match.matches[0]!.info.md5 }, { reveal: true });
  }

  function selectReplay(id: string | null): void {
    state = { ...state, replayId: id };
    replaysTab.setSelection(id);
    replaysTab.revealSelection();
    backdrop.setImage(replayBackground());
  }

  function setTab(tab: ScreenState['tab']): void {
    if (tab === state.tab) return;
    state = { ...state, tab };
    preview.stop();
    render();
    // Back where the tab was left, then the selection shown should the list have changed.
    if (tab === 'beatmaps') {
      setList.list.relayout();
      setList.list.scrollTop = state.scroll.beatmaps;
      setList.revealSelection(true);
    } else {
      replaysTab.relayout();
      replaysTab.scrollTop = state.scroll.replays;
      replaysTab.revealSelection();
    }
    scheduleSave();
  }

  /** Plays the selected difficulty (or `difficulty`) with Auto, or with `replay`. */
  function play(
    difficulty: IndexedDifficulty | null = null,
    replay: IndexedReplay | null = null,
  ): void {
    const target = difficulty ?? selectedDifficulty(beatmaps, state.selection);
    if (target === null || moving) return;
    const { info } = target;
    options.onPlay({
      setId: target.setId,
      filename: info.filename,
      title: `${info.artist} - ${info.title} [${info.version}]`,
      replay: replay?.info ?? null,
    });
  }

  function playReplay(replay: IndexedReplay): void {
    if (replay.difficulty === null) return;
    play(replay.difficulty, replay);
  }

  function clearFilters(): void {
    state = withoutFilters(state);
    searchInput.value = state.search;
    recompute(true);
    scheduleSave();
  }

  function deleteSelected(): void {
    if (state.tab === 'replays') {
      const replay = replays.replays.find((entry) => entry.id === state.replayId);
      if (replay) actions.deleteReplay(replay);
    } else if (state.selection !== null) {
      actions.deleteSet(state.selection.setId);
    }
  }

  // ---- Moving the library --------------------------------------------------------------------

  function stopFileWork(): void {
    preview.stop();
    loader.stop();
    setList.stopLoading();
    backdrop.setImage(null);
  }

  function prepareMove(): void {
    moving = true;
    stopFileWork();
  }

  function moved(location: LibraryLocation | null): void {
    moving = false;
    if (location !== null) {
      footer.querySelector('[data-field="dataDir"]')?.replaceChildren(location.path);
    }
    refresh().catch(reportError);
  }

  /** Takes prefs changed in the settings; the screen's own part (its tab, filter…) stays. */
  function setPrefs(next: Prefs): void {
    const appearanceChanged = next.appearance !== prefs.appearance;
    const autoChanged = next.auto !== prefs.auto;
    prefs = { ...next, library: prefs.library };
    if (appearanceChanged) {
      backdrop.setSettings(currentBackdrop(prefs.appearance));
      setList.relayout();
      replaysTab.relayout();
      setList.revealSelection();
    }
    if (autoChanged) detail.refreshAuto();
  }

  // ---- Keyboard ----------------------------------------------------------------------------------

  function runAction(action: LibraryAction): void {
    const replaysShown = state.tab === 'replays';
    switch (action) {
      case 'search':
        searchInput.focus();
        searchInput.select();
        return;
      case 'next':
      case 'previous': {
        const delta = action === 'next' ? 1 : -1;
        if (replaysShown) selectReplay(stepReplay(replays.replays, state.replayId, delta));
        else select(stepDifficulty(beatmaps, state.selection, delta), { reveal: true });
        return;
      }
      case 'nextSet':
      case 'previousSet': {
        if (replaysShown) return;
        const delta = action === 'nextSet' ? 1 : -1;
        select(stepSet(beatmaps, state.selection, delta), { reveal: true });
        return;
      }
      case 'play':
        if (replaysShown) {
          const replay = replays.replays.find((entry) => entry.id === state.replayId);
          if (replay) playReplay(replay);
        } else {
          play();
        }
        return;
      case 'delete':
        deleteSelected();
    }
  }

  listenLibraryKeys(searchInput, runAction, lifetime.signal);
  listenFileDrops(screen, (paths) => importPaths(paths).catch(reportError), lifetime.signal);

  // ---- Start -----------------------------------------------------------------------------------

  call('app.info', {}).then((info) => {
    if (disposed) return;
    footer.replaceChildren(
      el('span', { text: `Version ${info.version}`, attrs: { 'data-field': 'version' } }),
      el('span', { text: info.platform, attrs: { 'data-field': 'platform' } }),
      el('span', { class: 'mono', text: info.dataDir, attrs: { 'data-field': 'dataDir' } }),
    );
    footer.dataset.state = 'ready';
  }, reportError);
  render();
  refresh().catch(reportError);
  sourcesBar.start();
  // Without the bridge (a plain browser) the calls above already report the problem.
  const stopProgress = onEvent(window.ord, 'library.ppProgress', (progress) => {
    const running = progress.done < progress.total;
    ppText.dataset.state = running ? 'scanning' : 'idle';
    ppText.replaceChildren(
      ...(running
        ? [el('span', { class: 'spinner' }), el('span', { text: performanceText(progress) })]
        : []),
    );
  });
  const stopListening = onLibraryChanged(window.ord, () => {
    refresh().catch(reportError);
  });

  const dispose = (): void => {
    // Only the tab shown has a scroll position to read: the hidden one is not laid out (its
    // scrollTop reads 0), and its position was kept when it was left.
    state = withScroll(
      state,
      state.tab,
      state.tab === 'beatmaps' ? setList.list.scrollTop : replaysTab.scrollTop,
    );
    savePrefs();
    options.onLeave(state);
    disposed = true;
    stopListening();
    stopProgress();
    sourcesBar.dispose();
    queuePanel.dispose();
    lifetime.abort();
    preview.stop();
    loader.stop();
    setList.dispose();
    replaysTab.dispose();
    detail.dispose();
    online.dispose();
    filterPanel.dispose();
    sortSelect.destroy();
    backdrop.dispose();
  };
  return { dispose, setPrefs, prepareMove, moved };
}

/** The `ord://` URL of a difficulty's background (the protocol matches names case-insensitively). */
function backgroundUrl(difficulty: IndexedDifficulty): string {
  return beatmapSetFileUrl(difficulty.setId, difficulty.info.background!);
}
