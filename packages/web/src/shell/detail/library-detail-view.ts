/**
 * What the library screen shows for its selection: the detail panel of the selected difficulty,
 * the page background that goes with it, the preview of its song, and the welcome that takes the
 * list's place when there is nothing to list yet.
 */

import { previewDifficulty, previewOf } from './preview-target.ts';
import { beatmapSetFileUrl } from '../../library/files.ts';
import { showsOnboarding } from '../../library/source-model.ts';
import type { IndexedDifficulty } from '../../library/library-index.ts';
import { el } from '../../dom.ts';
import { openSettings } from '../../settings/settings-screen.ts';
import { openUseLibraryDialog } from '../../ui/library-use-dialog.ts';
import { DetailPanel } from './detail-panel.ts';
import type { LibraryScreen } from '../screen/library-screen.ts';
import { setIndexOf, selectedDifficulty } from '../screen/library-state.ts';
import type { AutoSettings } from '../../prefs/prefs.ts';
import { LibraryOnline } from '../online/library-online.ts';
import { onboarding } from '../screen/onboarding.ts';
import { difficultyBackgroundUrl } from '../lists/set-list.ts';

/** The `ord://` URL of a difficulty's background (the protocol matches names case-insensitively). */
function backgroundUrl(difficulty: IndexedDifficulty): string {
  return beatmapSetFileUrl(difficulty.setId, difficulty.info.background!);
}

export class LibraryDetail {
  readonly online: LibraryOnline;
  readonly panel: DetailPanel;
  readonly welcome = el('div', { class: 'library-welcome', attrs: { hidden: '' } });
  readonly #lib: LibraryScreen;

  constructor(lib: LibraryScreen) {
    this.#lib = lib;
    this.online = new LibraryOnline({
      replays: () => lib.data.index.replays,
      showReplay: (replay) => {
        lib.selection.setTab('replays');
        lib.selection.selectReplay(replay.id);
      },
      play: (difficulty, replay) => lib.selection.play(difficulty, replay),
      autoLoadLeaderboard: () => lib.prefs.songSelect.autoLoadLeaderboard,
      openAutoLoadSetting: () => openSettings('api'),
      onApiChange: () => {
        this.panel.refreshOnline();
        lib.tabs.replaysTab.refreshPanel();
        this.welcome.replaceChildren();
        this.renderBody();
      },
    });
    this.panel = new DetailPanel({
      loader: lib.loader,
      leaderboard: this.online.leaderboard,
      replayMenu: (replay) => lib.actions.replayMenu(replay),
      auto: () => lib.prefs.auto,
      reading: () => lib.reading,
      onSelect: (selection) => lib.selection.choose(selection),
      onPlay: (difficulty, replay) => lib.selection.play(difficulty, replay),
      onAutoChange: (auto: AutoSettings) => {
        lib.update({ auto });
        this.panel.refreshAuto();
      },
      setMenu: (match) => lib.actions.setMenu(match.set.id),
      compare: (replay) => lib.selection.compare(replay),
    });
  }

  renderDetail(): void {
    const { data, state } = this.#lib;
    const difficulty = selectedDifficulty(data.beatmaps, state.selection);
    const match =
      difficulty === null
        ? null
        : (data.beatmaps.sets[setIndexOf(data.beatmaps, difficulty.setId)] ?? null);
    this.panel.show(match, difficulty, data.beatmaps.filtered);
    const url =
      state.tab === 'replays'
        ? this.replayBackground()
        : state.tab === 'projects' || difficulty === null || match === null
          ? null
          : difficultyBackgroundUrl(match.set, difficulty);
    this.#lib.backdrop.setImage(url);
    this.followPreview();
  }

  /** The preview plays the song of the selected item's beatmap, on every tab. */
  followPreview(): void {
    const { data, state, tabs } = this.#lib;
    const target = previewOf(
      previewDifficulty({
        tab: state.tab,
        difficulty: selectedDifficulty(data.beatmaps, state.selection),
        replay: data.replays.replays.find((entry) => entry.id === state.replayId) ?? null,
        project: tabs.projects.heardProject(),
        index: data.index,
      }),
    );
    this.#lib.preview.follow(target?.url ?? null, target?.previewTime ?? -1);
  }

  /** The preview's switch was turned (the bar's click or F3): remembered, and acted on. */
  setMusicPreview(on: boolean): void {
    const lib = this.#lib;
    lib.tabs.topBar.setMusicPreview(on);
    lib.update({ songSelect: { ...lib.prefs.songSelect, musicPreview: on } });
    lib.preview.setEnabled(on);
    this.followPreview();
  }

  /** The background of the selected replay's beatmap. */
  replayBackground(): string | null {
    const { data, state } = this.#lib;
    const replay = data.replays.replays.find((entry) => entry.id === state.replayId);
    const difficulty = replay?.difficulty ?? null;
    return difficulty === null || difficulty.info.background === null
      ? null
      : backgroundUrl(difficulty);
  }

  renderBody(): void {
    const { data, statuses, tabs } = this.#lib;
    const greet = showsOnboarding(
      statuses,
      data.index.sets.map((set) => set.info),
      data.index.replays.map((r) => r.info),
    );
    // The welcome takes the list's place (and the whole width).
    this.welcome.hidden = !greet;
    tabs.beatmapsView.classList.toggle('is-welcome', greet);
    if (greet && !tabs.body.contains(this.welcome)) tabs.listElement.prepend(this.welcome);
    if (greet) tabs.emptyNote.hidden = true;
    if (greet && this.welcome.childElementCount === 0) {
      this.welcome.replaceChildren(
        onboarding({
          onPickFiles: () => this.#lib.pickFiles(),
          onScoreLink: () => this.online.openScoreLink(),
          apiUsable: this.online.api.usable,
          onLocateOsu: () => openSettings('folders'),
          onUseLibrary: () => openUseLibraryDialog(),
        }),
      );
    }
  }
}
