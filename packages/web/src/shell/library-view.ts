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

import type { LibraryLocation, LocalSourceStatus } from '@ord/core';
import { el } from '../dom.ts';
import { createQueuePanel } from '../export-ui/queue-panel.ts';
import { openSettings } from '../settings/settings-screen.ts';
import type { LibraryAction } from '../keys/shortcuts.ts';
import { beatmapSetFileUrl } from '../library/files.ts';
import { activeConditions } from '../library/filter.ts';
import { call, dropFiles, dropProjectFile, onEvent, onLibraryChanged } from '../ipc.ts';
import type { IndexedDifficulty, IndexedReplay } from '../library/library-index.ts';
import { audibleVolume } from '../audio/volume.ts';
import { currentMutes } from '../audio/volume-sync.ts';
import { DEFAULT_PREFS } from '../prefs/prefs.ts';
import type { AutoSettings, Prefs } from '../prefs/prefs.ts';
import { currentBackdrop } from '../ui/appearance.ts';
import { createBackdrop } from '../ui/backdrop.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { DetailPanel } from './detail-panel.ts';
import { ItemActions } from './item-actions.ts';
import { LibraryOnline } from './library-online.ts';
import { TopBar } from './top-bar.ts';
import { listenFileDrops, listenLibraryKeys } from './library-input.ts';
import { DifficultyLoader } from '../library/difficulty-loader.ts';
import { LibraryData } from './library-data.ts';
import { ListHead } from './list-head.ts';
import { ConditionChips, FilterPanel } from './filter-panel.ts';
import { pickSkin } from './library-model.ts';
import {
  beatmapCountText,
  initialState,
  libraryPrefsOf,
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
import { describeError, importSummary } from '../messages.ts';
import { onboarding } from './onboarding.ts';
import { PreviewPlayer } from './preview-audio.ts';
import { LibraryProjects } from './library-projects.ts';
import { openUseLibraryDialog } from '../ui/library-use-dialog.ts';
import { ReplaysTab } from './replays-tab.ts';
import { SetList, difficultyBackgroundUrl } from './set-list.ts';
import { showsOnboarding } from '../library/source-model.ts';
import { SourcesBar } from './sources-bar.ts';

interface PlayRequest {
  readonly setId: string;
  /** `.osu` file name inside the set folder. */
  readonly filename: string;
  /** "Artist - Title [Version]", for the playback's title while it loads. */
  readonly title: string;
  /** The difficulty's MD5 (lower-case hex). */
  readonly beatmapMd5: string;
  /** The id of the project to open; undefined opens the play's latest version. */
  readonly projectId: string | undefined;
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
  let statuses: readonly LocalSourceStatus[] | null = null;
  let disposed = false;
  let saveTimer = 0;
  const data = new LibraryData({
    state: () => state,
    setState: (next) => {
      state = next;
    },
    render: () => render(),
    onSkins: (skins) => {
      const skinId = pickSkin(skins, prefs.skinId, DEFAULT_PREFS.skinId);
      if (skinId !== null && skinId !== prefs.skinId) update({ skinId });
    },
    onListed: (firstShow) => {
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
    },
    onImported: (results) => {
      for (const message of importSummary(results)) showToast(message.text, message.kind);
    },
    selectSet: (setId) => selectSet(setId),
  });
  const refresh = (): Promise<void> => data.refresh();
  const importFiles = (tokens: string[]): Promise<void> => data.importFiles(tokens);
  /**
   * Imports dropped files: the main process checks their paths and names them by tokens. Those
   * it refuses are told; the others are imported.
   */
  const importDropped = async (files: File[]): Promise<void> => {
    // A project file goes to the projects (and the tab that lists them); the rest is imported.
    const isProject = (file: File): boolean => file.name.toLowerCase().endsWith('.ordproject');
    for (const file of files.filter(isProject)) projects.importDropped(await dropProjectFile(file));
    const others = files.filter((file) => !isProject(file));
    if (others.length === 0) return;
    const dropped = await dropFiles(others);
    for (const entry of dropped) {
      if (!entry.ok) showToast(`${entry.name}: ${entry.error.message}`, 'error');
    }
    await importFiles(dropped.flatMap((entry) => (entry.ok ? [entry.token] : [])));
  };
  const recompute = (strict: boolean): void => data.recompute(strict);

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
    volume: () => audibleVolume(prefs.volume, currentMutes()),
    onChange: (status) => topBar.setPreviewStatus(status),
  });
  preview.setEnabled(prefs.songSelect.musicPreview);
  const loader = new DifficultyLoader();
  const actions = new ItemActions({
    confirmDelete: () => prefs.library.confirmDelete,
    stopConfirming: () => {
      prefs = { ...prefs, library: { ...prefs.library, confirmDelete: false } };
      savePrefs();
    },
    findSet: (id) => data.index.sets.find((set) => set.id === id),
    // The preview plays a set's audio file: stopped first, it does not keep the file open (on
    // Windows that would keep the set from moving to the trash) or play on after the delete.
    beforeDelete: (item) => {
      if (item.kind === 'songs') preview.stop();
    },
    onError: reportError,
  });
  const replayActions = { replayMenu: (replay: IndexedReplay) => actions.replayMenu(replay) };
  const online = new LibraryOnline({
    replays: () => data.index.replays,
    showReplay: (replay) => {
      setTab('replays');
      selectReplay(replay.id);
    },
    play: (difficulty, replay) => play(difficulty, replay),
    autoLoadLeaderboard: () => prefs.songSelect.autoLoadLeaderboard,
    openAutoLoadSetting: () => openSettings('api'),
    onApiChange: () => {
      detail.refreshOnline();
      replaysTab.refreshPanel();
      welcome.replaceChildren();
      renderBody();
    },
  });
  const detail = new DetailPanel({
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

  const projects = new LibraryProjects({
    index: () => data.index,
    play: (difficulty, replay, projectId) => play(difficulty, replay, projectId),
    onError: reportError,
  });

  const sourcesBar: SourcesBar = new SourcesBar({
    onStatuses(next) {
      const was = showsOnboarding(
        statuses,
        data.index.sets.map((set) => set.info),
        data.index.replays.map((r) => r.info),
      );
      statuses = next;
      const now = showsOnboarding(
        statuses,
        data.index.sets.map((set) => set.info),
        data.index.replays.map((r) => r.info),
      );
      if (now !== was) renderBody();
    },
    onError: (error) => reportError(error),
  });

  const pickFiles = (): void => {
    void (async () => importFiles(await call('dialog.openImportFiles', {})))().catch(reportError);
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
    musicPreview: prefs.songSelect.musicPreview,
    onMusicPreview: (musicPreview) => setMusicPreview(musicPreview),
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
    filterPanel.update(state.filter, state.tab, data.index);
    filterPanel.toggle();
  });

  const listHead = new ListHead({
    list: 'beatmaps',
    sort: state.beatmapSort,
    scanLabel: sourcesBar.scanLabel,
    onSort: (beatmapSort) => {
      state = { ...state, beatmapSort };
      recompute(false);
      setList.revealSelection();
      scheduleSave();
    },
  });
  const emptyNote = el('div', { class: 'list-empty', attrs: { hidden: '' } });
  const listColumn = el('section', { class: 'list-col', attrs: { 'aria-label': 'Beatmap sets' } }, [
    listHead.element,
    listElement,
    emptyNote,
  ]);
  const beatmapsView = el('div', { class: 'beatmaps-view' }, [listColumn, detail.element]);
  const replaysHead = new ListHead({ list: 'replays' });
  const replaysView = el('div', { class: 'replays-col' }, [
    replaysHead.element,
    replaysTab.element,
  ]);
  const body = el('main', { class: 'library-body', attrs: { 'data-tab': state.tab } }, [
    beatmapsView,
    replaysView,
    projects.tab.element,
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

  // ---- Rendering ---------------------------------------------------------------------------

  function render(): void {
    body.dataset.tab = state.tab;
    topBar.setTab(state.tab);
    // The conditions are those of beatmaps and replays; the projects tab has only the search box.
    const filtered = state.tab === 'replays' ? 'replays' : 'beatmaps';
    chips.update(state.filter, filtered);
    topBar.setFilterCount(activeConditions(state.filter, filtered).length);
    filterPanel.update(state.filter, filtered, data.index);
    projects.setShown(state.tab === 'projects', state.search);
    listHead.update(
      beatmapCountText(data.beatmaps, {
        sets: data.index.sets.length,
        difficulties: data.index.difficulties.size,
        replays: data.index.replays.length,
      }),
      state.beatmapSort,
    );
    replaysHead.update(
      replayCountText(
        data.replays.replays.length,
        data.index.replays.length,
        data.replays.filtered,
      ),
    );
    setList.setSets(data.beatmaps.sets, data.beatmaps.filtered);
    setList.setSelection(state.selection);
    replaysTab.show(data.replays, state.replaySort, state.replayId);
    listElement.dataset.state = data.listed ? 'ready' : 'loading';
    renderEmpty();
    renderDetail();
    renderBody();
  }

  function renderEmpty(): void {
    const hasSets = data.index.sets.length > 0;
    if (!data.listed || data.beatmaps.sets.length > 0) {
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
    const difficulty = selectedDifficulty(data.beatmaps, state.selection);
    const match =
      difficulty === null
        ? null
        : (data.beatmaps.sets[setIndexOf(data.beatmaps, difficulty.setId)] ?? null);
    detail.show(match, difficulty, data.beatmaps.filtered);
    const url =
      state.tab === 'replays'
        ? replayBackground()
        : state.tab === 'projects' || difficulty === null || match === null
          ? null
          : difficultyBackgroundUrl(match.set, difficulty);
    backdrop.setImage(url);
    followPreview(difficulty);
  }

  /** The preview plays the selected beatmap's song (only the beatmaps tab has one selected). */
  function followPreview(difficulty = selectedDifficulty(data.beatmaps, state.selection)): void {
    const audio = difficulty?.info.audio ?? null;
    preview.follow(
      state.tab !== 'beatmaps' || difficulty === null || audio === null
        ? null
        : beatmapSetFileUrl(difficulty.setId, audio),
      difficulty?.info.previewTime ?? -1,
    );
  }

  /** The preview's switch was turned (the bar's click or F3): remembered, and acted on. */
  function setMusicPreview(on: boolean): void {
    topBar.setMusicPreview(on);
    update({ songSelect: { ...prefs.songSelect, musicPreview: on } });
    preview.setEnabled(on);
    followPreview();
  }

  function replayBackground(): string | null {
    const replay = data.replays.replays.find((entry) => entry.id === state.replayId);
    const difficulty = replay?.difficulty ?? null;
    return difficulty === null || difficulty.info.background === null
      ? null
      : backgroundUrl(difficulty);
  }

  function renderBody(): void {
    const greet = showsOnboarding(
      statuses,
      data.index.sets.map((set) => set.info),
      data.index.replays.map((r) => r.info),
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
          onUseLibrary: () => openUseLibraryDialog(),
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
    const match = data.beatmaps.sets[setIndexOf(data.beatmaps, setId)];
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
    // The beatmaps tab's detail panel is not shown on the others: nothing it waits for is asked.
    if (tab !== 'beatmaps') online.leaderboard.hide();
    render();
    // Back where the tab was left, then the selection shown should the list have changed.
    if (tab === 'beatmaps') {
      setList.list.relayout();
      setList.list.scrollTop = state.scroll.beatmaps;
      setList.revealSelection(true);
    } else if (tab === 'replays') {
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
    projectId?: string,
  ): void {
    const target = difficulty ?? selectedDifficulty(data.beatmaps, state.selection);
    if (target === null || data.moving) return;
    const { info } = target;
    options.onPlay({
      setId: target.setId,
      filename: info.filename,
      title: `${info.artist} - ${info.title} [${info.version}]`,
      beatmapMd5: info.md5,
      projectId,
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
      const replay = data.replays.replays.find((entry) => entry.id === state.replayId);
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
    data.moving = true;
    stopFileWork();
  }

  function moved(location: LibraryLocation | null): void {
    data.moving = false;
    if (location !== null) {
      footer.querySelector('[data-field="dataDir"]')?.replaceChildren(location.path);
    }
    refresh().catch(reportError);
  }

  /** Takes prefs changed in the settings; the screen's own part (its tab, filter…) stays. */
  function setPrefs(next: Prefs): void {
    const appearanceChanged = next.appearance !== prefs.appearance;
    const autoChanged = next.auto !== prefs.auto;
    const wasAutoLoad = prefs.songSelect.autoLoadLeaderboard;
    prefs = { ...next, library: prefs.library };
    if (appearanceChanged) {
      backdrop.setSettings(currentBackdrop(prefs.appearance));
      setList.relayout();
      replaysTab.relayout();
      setList.revealSelection();
    }
    if (autoChanged) detail.refreshAuto();
    if (next.songSelect.autoLoadLeaderboard !== wasAutoLoad) detail.refreshOnline();
  }

  // ---- Keyboard ----------------------------------------------------------------------------------

  function runAction(action: LibraryAction): void {
    const replaysShown = state.tab === 'replays';
    // The projects tab has no selection to move or play: only the search box and the preview's
    // switch.
    if (state.tab === 'projects' && action !== 'search' && action !== 'musicPreview') return;
    switch (action) {
      case 'search':
        searchInput.focus();
        searchInput.select();
        return;
      case 'next':
      case 'previous': {
        const delta = action === 'next' ? 1 : -1;
        if (replaysShown) selectReplay(stepReplay(data.replays.replays, state.replayId, delta));
        else select(stepDifficulty(data.beatmaps, state.selection, delta), { reveal: true });
        return;
      }
      case 'nextSet':
      case 'previousSet': {
        if (replaysShown) return;
        const delta = action === 'nextSet' ? 1 : -1;
        select(stepSet(data.beatmaps, state.selection, delta), { reveal: true });
        return;
      }
      case 'play':
        if (replaysShown) {
          const replay = data.replays.replays.find((entry) => entry.id === state.replayId);
          if (replay) playReplay(replay);
        } else {
          play();
        }
        return;
      case 'delete':
        deleteSelected();
        return;
      case 'musicPreview':
        setMusicPreview(!prefs.songSelect.musicPreview);
    }
  }

  listenLibraryKeys(searchInput, runAction, lifetime.signal);
  listenFileDrops(screen, (files) => importDropped(files).catch(reportError), lifetime.signal);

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
  const stopProgress = onEvent(window.ord, 'library.ppProgress', (progress) =>
    listHead.showPerformance(progress),
  );
  const stopListening = onLibraryChanged(window.ord, () => {
    refresh().catch(reportError);
  });

  const dispose = (): void => {
    // Only the tab shown has a scroll position to read: the hidden one is not laid out (its
    // scrollTop reads 0), and its position was kept when it was left.
    state = withScroll(
      state,
      state.tab,
      state.tab === 'beatmaps'
        ? setList.list.scrollTop
        : state.tab === 'replays'
          ? replaysTab.scrollTop
          : 0,
    );
    savePrefs();
    options.onLeave(state);
    disposed = true;
    data.dispose();
    stopListening();
    stopProgress();
    sourcesBar.dispose();
    queuePanel.dispose();
    lifetime.abort();
    preview.stop();
    loader.stop();
    setList.dispose();
    replaysTab.dispose();
    projects.dispose();
    detail.dispose();
    online.dispose();
    filterPanel.dispose();
    listHead.dispose();
    backdrop.dispose();
  };
  return { dispose, setPrefs, prepareMove, moved };
}

/** The `ord://` URL of a difficulty's background (the protocol matches names case-insensitively). */
function backgroundUrl(difficulty: IndexedDifficulty): string {
  return beatmapSetFileUrl(difficulty.setId, difficulty.info.background!);
}
