/**
 * The library screen's state and parts: the screen state and the prefs it keeps, the lists, and
 * the controllers that show them (`library-tabs.ts`, `library-detail-view.ts`) and move the
 * selection (`library-selection.ts`). `mountLibrary` (`library-view.ts`) makes one.
 */

import type { LibraryLocation, LibraryProblem, LocalSourceStatus } from '@ord/core';
import { audibleVolume } from '../../audio/volume.ts';
import { currentMutes } from '../../audio/volume-sync.ts';
import { el } from '../../dom.ts';
import {
  IpcCallError,
  call,
  dropFiles,
  dropProjectFile,
  onEvent,
  onLibraryChanged,
} from '../../ipc.ts';
import { DifficultyLoader } from '../../library/difficulty-loader.ts';
import { baseName, describeError, describeIpcError, importSummary } from '../../messages.ts';
import { DEFAULT_PREFS } from '../../prefs/prefs.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { currentBackdrop } from '../../ui/appearance.ts';
import { createBackdrop } from '../../ui/backdrop.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { ItemActions } from './item-actions.ts';
import { LibraryData } from './library-data.ts';
import { LibraryDetail } from '../detail/library-detail-view.ts';
import { listenFileDrops, listenLibraryKeys } from './library-input.ts';
import { pickSkin } from './library-model.ts';
import { LibrarySelection } from './library-selection.ts';
import { askImportVideos } from '../import/import-videos-dialog.ts';
import { chooseImportVideos } from '../import/import-videos.ts';
import {
  initialState,
  libraryPrefsOf,
  withLibrarySettings,
  readingFirstTime,
  withScroll,
} from './library-state.ts';
import type { ScreenState } from './library-state.ts';
import { LibraryTabs } from './library-tabs.ts';
import type { LibraryViewOptions } from './library-types.ts';
import { openMoveDialog } from './library-dialogs.ts';
import { refreshAssets } from '../../assets/asset-catalogue.ts';
import { libraryNotice } from './library-notice.ts';
import { PreviewPlayer } from '../detail/preview-audio.ts';

/** How long the prefs wait for more changes before they are saved, ms. */
const SAVE_DELAY_MS = 400;

export class LibraryScreen {
  readonly options: LibraryViewOptions;
  state: ScreenState;
  prefs: Prefs;
  /** The state of the local osu! folders, once the sources bar knows it. */
  statuses: readonly LocalSourceStatus[] | null = null;
  disposed = false;
  /** The question of the import asked last; the next one waits for it. */
  #asking: Promise<unknown> = Promise.resolve();
  readonly lifetime = new AbortController();
  readonly data: LibraryData;
  readonly preview: PreviewPlayer;
  readonly loader = new DifficultyLoader();
  readonly actions: ItemActions;
  readonly detail: LibraryDetail;
  readonly tabs: LibraryTabs;
  readonly selection: LibrarySelection;
  readonly footer: HTMLElement;
  readonly backdrop: ReturnType<typeof createBackdrop>;
  /** A source is read for the first time: the lists may lack its replays (see `readingFirstTime`). */
  get reading(): boolean {
    return readingFirstTime(this.statuses);
  }

  readonly #notice = el('div', { attrs: { 'data-notice': 'library' } });
  #saveTimer = 0;
  #stopListening: () => void = () => {};
  #stopProgress: () => void = () => {};
  #stopProblems: () => void = () => {};

  constructor(root: HTMLElement, options: LibraryViewOptions) {
    this.options = options;
    this.prefs = { ...options.prefs };
    this.state = options.position ?? initialState(this.prefs.library);
    this.data = new LibraryData({
      state: () => this.state,
      setState: (next) => {
        this.state = next;
      },
      render: () => this.render(),
      onSkins: (skins) => {
        const skinId = pickSkin(skins, this.prefs.skinId, DEFAULT_PREFS.skinId);
        if (skinId !== null && skinId !== this.prefs.skinId) this.update({ skinId });
      },
      onListed: (firstShow) => {
        this.detail.online.listed();
        if (firstShow) {
          // Measured as laid out now (the window may have changed size meanwhile).
          const { setList, replaysTab } = this.tabs;
          setList.list.relayout();
          replaysTab.relayout();
          setList.list.scrollTop = this.state.scroll.beatmaps;
          replaysTab.scrollTop = this.state.scroll.replays;
          // Shown, should the list have changed meanwhile.
          if (this.state.tab === 'beatmaps') setList.revealSelection(true);
          else replaysTab.revealSelection();
        }
      },
      onImported: (results) => {
        for (const message of importSummary(results)) showToast(message.text, message.kind);
      },
      selectSet: (setId) => this.selection.selectSet(setId),
      reading: () => this.reading,
      chooseVideos: (tokens) => this.#chooseVideos(tokens),
    });
    this.preview = new PreviewPlayer({
      volume: () => audibleVolume(this.prefs.volume, currentMutes()),
      onChange: (status) => this.tabs.topBar.setPreviewStatus(status),
    });
    this.preview.setEnabled(this.prefs.songSelect.musicPreview);
    this.actions = new ItemActions({
      confirmDelete: () => this.prefs.library.confirmDelete,
      stopConfirming: () => this.stopConfirming(),
      findSet: (id) => this.data.index.sets.find((set) => set.id === id),
      // The preview plays a set's audio file: stopped first, it does not keep the file open (on
      // Windows that would keep the set from moving to the trash) or play on after the delete.
      beforeDelete: (item) => {
        if (item.kind === 'songs') this.preview.stop();
      },
      openInStudio: (replay) => this.selection.openReplayInStudio(replay),
      verticalVersion: (replay) => this.tabs.projects.verticalVersion(replay),
      openVertical: (replay, id) => this.selection.openVerticalVersion(replay, id),
      onError: (error) => this.reportError(error),
    });
    this.detail = new LibraryDetail(this);
    this.tabs = new LibraryTabs(this);
    this.selection = new LibrarySelection(this);

    this.footer = el('footer', { class: 'library-footer faint', attrs: { id: 'app-info' } });
    const dropzone = el('div', { class: 'drop-overlay', attrs: { 'aria-hidden': 'true' } }, [
      el('div', { class: 'drop-overlay__box' }, [
        icon('download'),
        el('b', { text: 'Drop to import' }),
        el('span', { text: '.osz beatmap sets · .osk skins · .osr replays' }),
      ]),
    ]);
    const screen = el('div', { class: 'library has-backdrop' }, [
      el('header', { class: 'library-top' }, [
        this.tabs.topBar.element,
        this.tabs.chips.element,
        this.#notice,
        this.tabs.sourcesBar.scanLine,
      ]),
      this.tabs.body,
      this.footer,
      dropzone,
    ]);
    root.replaceChildren(screen);
    this.backdrop = createBackdrop(screen, currentBackdrop(this.prefs.appearance));
    this.tabs.topBar.searchInput.value = this.state.search;
    listenLibraryKeys(
      this.tabs.topBar.searchInput,
      (action) => this.selection.runAction(action),
      this.lifetime.signal,
    );
    listenFileDrops(
      screen,
      (files) => this.#importDropped(files).catch((error) => this.reportError(error)),
      this.lifetime.signal,
    );
  }

  /** Shows the state: the tabs, the detail panel and the welcome. */
  render(): void {
    this.tabs.render();
    this.detail.renderDetail();
    this.detail.renderBody();
  }

  /**
   * Imports dropped files: the main process checks their paths and names them by tokens. Those
   * it refuses are told; the others are imported.
   */
  async #importDropped(files: File[]): Promise<void> {
    // A project file goes to the projects (and the tab that lists them); the rest is imported.
    const isProject = (file: File): boolean => file.name.toLowerCase().endsWith('.ordproject');
    for (const file of files.filter(isProject)) {
      this.tabs.projects.importDropped(await dropProjectFile(file));
    }
    const others = files.filter((file) => !isProject(file));
    if (others.length === 0) return;
    const dropped = await dropFiles(others);
    for (const entry of dropped) {
      if (!entry.ok) showToast(`${entry.name}: ${describeIpcError(entry.error)}`, 'error');
    }
    await this.data.importFiles(dropped.flatMap((entry) => (entry.ok ? [entry.token] : [])));
  }

  /** Imports the files `tokens` name (handed over by the studio). */
  importTokens(tokens: readonly string[]): void {
    this.data.importFiles([...tokens]).catch((error: unknown) => this.reportError(error));
  }

  /** Asks for files to import (the import dialog) and imports them. */
  pickFiles(): void {
    void (async () => this.data.importFiles(await call('dialog.openImportFiles', {})))().catch(
      (error) => this.reportError(error),
    );
  }

  /**
   * Whether an import of `tokens` keeps the videos; null when the user cancels it. Imports are
   * asked one after another: a drop while the question is open waits for the answer, which may
   * settle it ("Don't ask again").
   */
  #chooseVideos(tokens: readonly string[]): Promise<boolean | null> {
    const ask = (): Promise<boolean | null> =>
      chooseImportVideos(this.prefs.library, tokens, {
        list: (listed) => call('library.listImportVideos', { tokens: [...listed] }),
        ask: askImportVideos,
        save: (settings) => this.update({ library: { ...this.prefs.library, ...settings } }),
      });
    const answer = this.#asking.then(ask, ask);
    this.#asking = answer.catch(() => undefined);
    return answer;
  }

  /** Deleting asks no more ("Don't ask again"). */
  stopConfirming(): void {
    this.prefs = { ...this.prefs, library: { ...this.prefs.library, confirmDelete: false } };
    this.savePrefs();
  }

  savePrefs(): void {
    window.clearTimeout(this.#saveTimer);
    this.#saveTimer = 0;
    this.prefs = {
      ...this.prefs,
      library: libraryPrefsOf(this.state, this.prefs.library),
    };
    this.options.onPrefsChange(this.prefs);
  }

  scheduleSave(): void {
    window.clearTimeout(this.#saveTimer);
    this.#saveTimer = window.setTimeout(() => this.savePrefs(), SAVE_DELAY_MS);
  }

  update(patch: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    this.options.onPrefsChange(this.prefs);
  }

  reportError(error: unknown): void {
    if (this.disposed) return;
    console.error(error);
    showToast(describeError(error), 'error');
    if (error instanceof IpcCallError && error.code === 'FOLDER_UNREACHABLE') this.#askProblem();
  }

  /** Told once: by the notice above the lists when it is about the projects. */
  projectsAway(error: IpcCallError): void {
    call('library.problem', {}).then(
      (problem) => {
        if (this.disposed) return;
        this.#showProblem(problem);
        const told = problem?.kind === 'folderAway' && baseName(problem.folder) === 'projects';
        if (!told) showToast(describeError(error), 'error');
      },
      (failure) => this.reportError(failure),
    );
  }

  #stopFileWork(): void {
    this.preview.stop();
    this.loader.stop();
    this.tabs.setList.stopLoading();
    this.tabs.projects.tab.stopLoading();
    this.backdrop.setImage(null);
  }

  /** The library is about to move: the screen stops reading its files. */
  prepareMove(): void {
    this.data.moving = true;
    this.#stopFileWork();
  }

  /** The move ended (`location` is the new one, null when it failed): the lists are read again. */
  moved(location: LibraryLocation | null): void {
    this.data.moving = false;
    if (location !== null) {
      this.footer.querySelector('[data-field="dataDir"]')?.replaceChildren(location.path);
      this.#showProblem(location.problem);
    }
    this.data.refresh().catch((error) => this.reportError(error));
  }

  #askProblem(): void {
    call('library.problem', {}).then(
      (problem) => {
        if (!this.disposed) this.#showProblem(problem);
      },
      (error) => this.reportError(error),
    );
  }

  #showProblem(problem: LibraryProblem | null): void {
    const move = (): void =>
      openMoveDialog({
        prepare: () => this.prepareMove(),
        onFinished: (location) => this.moved(location),
      });
    const reread = (still: LibraryProblem): void => {
      this.#showProblem(still);
      this.tabs.projects.reload();
      void refreshAssets();
      this.data.refresh().catch((error) => this.reportError(error));
    };
    const notice = problem === null ? [] : [libraryNotice(problem, move, reread)];
    this.#notice.replaceChildren(...notice);
  }

  /** Takes prefs changed in the settings; the screen's own part (its tab, filter…) stays. */
  setPrefs(next: Prefs): void {
    const { setList, replaysTab } = this.tabs;
    const appearanceChanged = next.appearance !== this.prefs.appearance;
    const autoChanged = next.auto !== this.prefs.auto;
    const wasAutoLoad = this.prefs.songSelect.autoLoadLeaderboard;
    this.prefs = { ...next, library: withLibrarySettings(this.prefs.library, next.library) };
    if (appearanceChanged) {
      this.backdrop.setSettings(currentBackdrop(this.prefs.appearance));
      setList.relayout();
      replaysTab.relayout();
      setList.revealSelection();
    }
    if (autoChanged) this.detail.panel.refreshAuto();
    if (next.songSelect.autoLoadLeaderboard !== wasAutoLoad) this.detail.panel.refreshOnline();
  }

  /** Reads the app's details for the footer and the lists; the lists follow the library. */
  start(): void {
    call('app.info', {}).then(
      (info) => {
        if (this.disposed) return;
        this.footer.replaceChildren(
          el('span', { text: `Version ${info.version}`, attrs: { 'data-field': 'version' } }),
          el('span', { text: info.platform, attrs: { 'data-field': 'platform' } }),
          el('span', { class: 'mono', text: info.dataDir, attrs: { 'data-field': 'dataDir' } }),
        );
        this.footer.dataset.state = 'ready';
      },
      (error) => this.reportError(error),
    );
    this.#askProblem();
    this.#stopProblems = onEvent(window.ord, 'library.problemChanged', ({ problem }) =>
      this.#showProblem(problem),
    );
    this.render();
    this.data.refresh().catch((error) => this.reportError(error));
    this.tabs.sourcesBar.start();
    // Without the bridge (a plain browser) the calls above already report the problem.
    this.#stopProgress = onEvent(window.ord, 'library.ppProgress', (progress) =>
      this.tabs.listHead.showPerformance(progress),
    );
    this.#stopListening = onLibraryChanged(window.ord, () => {
      this.data.refresh().catch((error) => this.reportError(error));
    });
  }

  dispose(): void {
    const { setList, replaysTab } = this.tabs;
    // Only the tab shown has a scroll position to read: the hidden one is not laid out (its
    // scrollTop reads 0), and its position was kept when it was left.
    this.state = withScroll(
      this.state,
      this.state.tab,
      this.state.tab === 'beatmaps'
        ? setList.list.scrollTop
        : this.state.tab === 'replays'
          ? replaysTab.scrollTop
          : 0,
    );
    this.savePrefs();
    this.options.onLeave(this.state);
    this.disposed = true;
    this.data.dispose();
    this.#stopListening();
    this.#stopProgress();
    this.#stopProblems();
    this.tabs.sourcesBar.dispose();
    this.tabs.queuePanel.dispose();
    this.lifetime.abort();
    this.preview.stop();
    this.loader.stop();
    setList.dispose();
    replaysTab.dispose();
    this.tabs.projects.dispose();
    this.detail.panel.dispose();
    this.detail.online.dispose();
    this.tabs.filterPanel.dispose();
    this.tabs.listHead.dispose();
    this.backdrop.dispose();
  }
}
