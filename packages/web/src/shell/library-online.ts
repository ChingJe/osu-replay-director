/**
 * The library screen's online parts, which need the osu! API: whether it is set up, and the
 * detail panel's leaderboard tab.
 */

import type { IndexedDifficulty, IndexedReplay } from '../library/library-index.ts';
import { ApiAccess } from './api-access.ts';
import { LeaderboardTab } from './leaderboard-tab.ts';

export interface LibraryOnlineOptions {
  /** Every replay of the library, as last listed. */
  replays(): readonly IndexedReplay[];
  play(difficulty: IndexedDifficulty, replay: IndexedReplay): void;
  /** The API was set up or removed: the parts that use it are shown again. */
  onApiChange(): void;
}

export class LibraryOnline {
  readonly api: ApiAccess;
  readonly leaderboard: LeaderboardTab;
  private readonly options: LibraryOnlineOptions;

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
  }

  dispose(): void {
    this.api.dispose();
  }

  private find(id: string): IndexedReplay | null {
    return this.options.replays().find((replay) => replay.id === id) ?? null;
  }
}
