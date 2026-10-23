/**
 * The library screen's online parts, which need the osu! API: whether it is set up, the detail
 * panel's leaderboard tab, the look-up of a missing beatmap, and the score link dialog with the
 * selection of the replay it downloaded once the library lists it.
 */

import type { IndexedDifficulty, IndexedReplay } from '../library/library-index.ts';
import { ApiAccess } from './api-access.ts';
import { BeatmapLookup } from './beatmap-lookup.ts';
import { LeaderboardTab } from './leaderboard-tab.ts';
import { openScoreLinkDialog } from './score-link-dialog.ts';

export interface LibraryOnlineOptions {
  /** Every replay of the library, as last listed. */
  replays(): readonly IndexedReplay[];
  /** Shows `replay` selected in the replays tab. */
  showReplay(replay: IndexedReplay): void;
  play(difficulty: IndexedDifficulty, replay: IndexedReplay): void;
  /** The API was set up or removed: the parts that use it are shown again. */
  onApiChange(): void;
}

export class LibraryOnline {
  readonly api: ApiAccess;
  readonly leaderboard: LeaderboardTab;
  readonly lookup: BeatmapLookup;
  private readonly options: LibraryOnlineOptions;
  /** A replay just downloaded, to select as soon as the library lists it. */
  private pending: { id: string; resolve(replay: IndexedReplay | null): void } | null = null;

  constructor(options: LibraryOnlineOptions) {
    this.options = options;
    this.api = new ApiAccess(() => options.onApiChange());
    this.leaderboard = new LeaderboardTab({
      api: this.api,
      replayOfScore: (scoreId) =>
        options.replays().find((replay) => replay.info.apiScoreId === scoreId) ?? null,
      replay: (id) => this.find(id),
      onPlay: (difficulty, replay) => options.play(difficulty, replay),
    });
    this.lookup = new BeatmapLookup(this.api);
  }

  openScoreLink(): void {
    openScoreLinkDialog({
      api: this.api,
      reveal: (id) => this.reveal(id),
      play: (replay) => {
        if (replay.difficulty !== null) this.options.play(replay.difficulty, replay);
      },
    });
  }

  /** The library was listed again. */
  listed(): void {
    const pending = this.pending;
    const replay = pending === null ? null : this.find(pending.id);
    if (pending === null || replay === null) return;
    this.pending = null;
    this.options.showReplay(replay);
    pending.resolve(replay);
  }

  dispose(): void {
    this.api.dispose();
    this.pending?.resolve(null);
    this.pending = null;
  }

  /** Selects the replay `id` once listed (at once when it already is). */
  private reveal(id: string): Promise<IndexedReplay | null> {
    this.pending?.resolve(null);
    return new Promise((resolve) => {
      this.pending = { id, resolve };
      this.listed();
    });
  }

  private find(id: string): IndexedReplay | null {
    return this.options.replays().find((replay) => replay.id === id) ?? null;
  }
}
