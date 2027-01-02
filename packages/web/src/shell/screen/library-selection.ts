/**
 * Selecting and playing on the library screen: moving the selection of the beatmap sets and the
 * replays, switching tabs, starting a playback, clearing the filters, deleting the selection, and
 * the keyboard commands that do these.
 */

import type { LibraryAction } from '../../keys/shortcuts.ts';
import type { IndexedDifficulty, IndexedReplay } from '../../library/library-index.ts';
import { playerLabel } from '../../library/replay-model.ts';
import { openCompareDialog } from '../compare/compare-dialog.ts';
import { createTwoPlays } from '../compare/create-two-plays.ts';
import type { LibraryScreen } from './library-screen.ts';
import {
  selectedDifficulty,
  setIndexOf,
  stepDifficulty,
  stepReplay,
  stepSet,
  withoutFilters,
} from './library-state.ts';
import type { ScreenState, Selection } from './library-state.ts';

export const placeOf = ({ setId, info }: IndexedDifficulty) => ({
  setId,
  filename: info.filename,
  title: `${info.artist} - ${info.title} [${info.version}]`,
  beatmapMd5: info.md5,
});

export class LibrarySelection {
  readonly #lib: LibraryScreen;
  #choices = 0;
  #replayChoices = 0;

  constructor(lib: LibraryScreen) {
    this.#lib = lib;
  }

  /**
   * How many times the user selected a beatmap by a click or a key, the one selected already
   * included. What the program selects (an import, a new listing) is not counted.
   */
  get choices(): number {
    return this.#choices;
  }

  get replayChoices(): number {
    return this.#replayChoices;
  }

  /** The user selected a difficulty. */
  choose(selection: Selection | null): void {
    this.#choices++;
    this.select(selection, { reveal: true });
  }

  /** The user selected a set. */
  chooseSet(setId: string): void {
    this.#choices++;
    this.selectSet(setId);
  }

  select(selection: Selection | null, { reveal }: { reveal: boolean }): void {
    const lib = this.#lib;
    lib.state = { ...lib.state, selection };
    lib.tabs.setList.setSelection(selection);
    lib.detail.renderDetail();
    if (reveal) lib.tabs.setList.revealSelection();
    lib.scheduleSave();
  }

  selectSet(setId: string): void {
    const { data, state } = this.#lib;
    const match = data.beatmaps.sets[setIndexOf(data.beatmaps, setId)];
    if (match === undefined) return;
    if (state.selection?.setId === setId) return;
    this.select({ setId, md5: match.matches[0]!.info.md5 }, { reveal: true });
  }

  chooseReplay(id: string | null): void {
    this.#replayChoices++;
    this.selectReplay(id);
  }

  selectReplay(id: string | null): void {
    const lib = this.#lib;
    lib.state = { ...lib.state, replayId: id };
    lib.tabs.replaysTab.setSelection(id);
    lib.tabs.replaysTab.revealSelection();
    lib.backdrop.setImage(lib.detail.replayBackground());
    lib.detail.followPreview();
  }

  setTab(tab: ScreenState['tab']): void {
    const lib = this.#lib;
    if (tab === lib.state.tab) return;
    lib.state = { ...lib.state, tab };
    // The beatmaps tab's detail panel is not shown on the others: nothing it waits for is asked.
    if (tab !== 'beatmaps') lib.detail.online.leaderboard.hide();
    lib.render();
    // Back where the tab was left, then the selection shown should the list have changed.
    const { setList, replaysTab } = lib.tabs;
    if (tab === 'beatmaps') {
      setList.list.relayout();
      setList.list.scrollTop = lib.state.scroll.beatmaps;
      setList.revealSelection(true);
    } else if (tab === 'replays') {
      replaysTab.relayout();
      replaysTab.scrollTop = lib.state.scroll.replays;
      replaysTab.revealSelection();
    }
    lib.scheduleSave();
  }

  /** Plays the selected difficulty (or `difficulty`) with Auto, or with `replay`. */
  play(
    difficulty: IndexedDifficulty | null = null,
    replay: IndexedReplay | null = null,
    projectId?: string,
    openStudio = false,
    newVertical = false,
  ): void {
    const { data, state, options } = this.#lib;
    const target = difficulty ?? selectedDifficulty(data.beatmaps, state.selection);
    if (target === null || data.moving) return;
    options.onPlay({
      ...placeOf(target),
      projectId,
      openStudio,
      newVertical,
      replay: replay?.info ?? null,
    });
  }

  playReplay(replay: IndexedReplay): void {
    if (replay.difficulty === null) return;
    this.play(replay.difficulty, replay);
  }

  /** Opens the replay's play with the studio open, on the version it opens with. */
  openReplayInStudio(replay: IndexedReplay): void {
    if (replay.difficulty === null) return;
    this.play(replay.difficulty, replay, undefined, true);
  }

  /** Opens the vertical version `id` of the replay in the studio; null: asks there how to make one. */
  openVerticalVersion(replay: IndexedReplay, id: string | null): void {
    if (replay.difficulty === null) return;
    this.play(replay.difficulty, replay, id ?? undefined, true, id === null);
  }

  /** Asks for a replay to compare `replay` with, and opens the project made of the two. */
  compare(replay: IndexedReplay): void {
    const { difficulty, info } = replay;
    const { data, importSettings } = this.#lib;
    if (difficulty === null || data.moving) return;
    openCompareDialog({
      title: `Compare ${playerLabel(info)} with…`,
      action: 'Create',
      working: 'Creating…',
      first: info,
      lists: {
        sets: data.index.sets.map((set) => set.info),
        replays: data.index.replays.map((one) => one.info),
      },
      importSettings,
      take: async (second, closed) => {
        const made = await createTwoPlays({ ...placeOf(difficulty), replay: info }, second, closed);
        return made && (() => this.play(difficulty, replay, made.id, true));
      },
    });
  }

  clearFilters(): void {
    const lib = this.#lib;
    lib.state = withoutFilters(lib.state);
    lib.tabs.topBar.searchInput.value = lib.state.search;
    lib.data.recompute(true);
    lib.scheduleSave();
  }

  #deleteSelected(): void {
    const { data, state, actions } = this.#lib;
    if (state.tab === 'replays') {
      const replay = data.replays.replays.find((entry) => entry.id === state.replayId);
      if (replay) actions.deleteReplay(replay);
    } else if (state.selection !== null) {
      actions.deleteSet(state.selection.setId);
    }
  }

  /** Runs a keyboard command of the library screen. */
  runAction(action: LibraryAction): void {
    const lib = this.#lib;
    const { data, state } = lib;
    const { searchInput } = lib.tabs.topBar;
    const replaysShown = state.tab === 'replays';
    // The rows of the projects tab have their own keys (they take the focus).
    if (state.tab === 'projects' && action === 'delete') lib.tabs.projects.tab.deleteSelected();
    if (state.tab === 'projects' && action !== 'search' && action !== 'musicPreview') return;
    switch (action) {
      case 'search':
        searchInput.focus();
        searchInput.select();
        return;
      case 'next':
      case 'previous': {
        const delta = action === 'next' ? 1 : -1;
        if (replaysShown)
          this.chooseReplay(stepReplay(data.replays.replays, state.replayId, delta));
        else this.choose(stepDifficulty(data.beatmaps, state.selection, delta));
        return;
      }
      case 'nextSet':
      case 'previousSet': {
        if (replaysShown) return;
        const delta = action === 'nextSet' ? 1 : -1;
        this.choose(stepSet(data.beatmaps, state.selection, delta));
        return;
      }
      case 'play':
        if (replaysShown) {
          const replay = data.replays.replays.find((entry) => entry.id === state.replayId);
          if (replay) this.playReplay(replay);
        } else {
          this.play();
        }
        return;
      case 'delete':
        this.#deleteSelected();
        return;
      case 'musicPreview':
        lib.detail.setMusicPreview(!lib.prefs.songSelect.musicPreview);
    }
  }
}
