/**
 * The library screen's online parts, which need the osu! API: whether it is set up, the detail
 * panel's leaderboard tab, the look-up of a missing beatmap, and the score link dialog with the
 * selection of the replay it downloaded once the library lists it (waiting a few seconds at
 * most, so the dialog never hangs on a list that does not come).
 */

import type { IndexedDifficulty, IndexedReplay } from '../../library/library-index.ts';
import { ApiAccess } from './api-access.ts';
import { BeatmapLookup } from './beatmap-lookup.ts';
import { LeaderboardTab } from '../detail/leaderboard-tab.ts';
import { openScoreLinkDialog } from './score-link-dialog.ts';

/** How long a downloaded replay is waited for in the library's list before giving up. */
export const REVEAL_WAIT_MS = 5000;

/**
 * The replay just downloaded, selected as soon as the library lists it: `wait` resolves to it,
 * or to null when it is not listed within `REVEAL_WAIT_MS` (or another replay is waited for, or
 * the wait is stopped).
 */
export class PendingReveal<T> {
  private pending: {
    id: string;
    resolve(item: T | null): void;
    timer: number;
    release(): void;
  } | null = null;

  private readonly find: (id: string) => T | null;
  private readonly show: (item: T) => void;

  constructor(find: (id: string) => T | null, show: (item: T) => void) {
    this.find = find;
    this.show = show;
  }

  /** Waits for `id` (resolved at once when it is already listed) until `stop` aborts. */
  wait(id: string, stop?: AbortSignal): Promise<T | null> {
    if (stop?.aborted === true) return Promise.resolve(null);
    this.settle(null);
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        if (this.pending?.timer === timer) this.settle(null);
      }, REVEAL_WAIT_MS);
      const onAbort = (): void => {
        if (this.pending?.timer === timer) this.settle(null);
      };
      stop?.addEventListener('abort', onAbort);
      this.pending = {
        id,
        resolve,
        timer,
        release: () => stop?.removeEventListener('abort', onAbort),
      };
      this.listed();
    });
  }

  /** The library was listed again: the replay waited for is selected if it is there. */
  listed(): void {
    if (this.pending === null) return;
    const item = this.find(this.pending.id);
    if (item === null) return;
    this.show(item);
    this.settle(item);
  }

  /** Stops waiting, resolving the wait to `item`. */
  settle(item: T | null): void {
    const pending = this.pending;
    if (pending === null) return;
    this.pending = null;
    window.clearTimeout(pending.timer);
    pending.release();
    pending.resolve(item);
  }
}

export interface LibraryOnlineOptions {
  /** Every replay of the library, as last listed. */
  replays(): readonly IndexedReplay[];
  /** Shows `replay` selected in the replays tab. */
  showReplay(replay: IndexedReplay): void;
  play(difficulty: IndexedDifficulty, replay: IndexedReplay): void;
  /** The API was set up or removed: the parts that use it are shown again. */
  onApiChange(): void;
  /** Whether leaderboards are loaded without being asked for (the setting). */
  autoLoadLeaderboard(): boolean;
  /** Opens the settings where that is chosen. */
  openAutoLoadSetting(): void;
}

export class LibraryOnline {
  readonly api: ApiAccess;
  readonly leaderboard: LeaderboardTab;
  readonly lookup: BeatmapLookup;
  private readonly options: LibraryOnlineOptions;
  /** A replay just downloaded, to select as soon as the library lists it. */
  private readonly pending: PendingReveal<IndexedReplay>;

  constructor(options: LibraryOnlineOptions) {
    this.options = options;
    this.api = new ApiAccess(() => options.onApiChange());
    this.leaderboard = new LeaderboardTab({
      api: this.api,
      replayOfScore: (scoreId) =>
        options.replays().find((replay) => replay.info.apiScoreId === scoreId) ?? null,
      replay: (id) => this.find(id),
      onPlay: (difficulty, replay) => options.play(difficulty, replay),
      autoLoad: () => options.autoLoadLeaderboard(),
      openAutoLoadSetting: () => options.openAutoLoadSetting(),
    });
    this.lookup = new BeatmapLookup(this.api);
    this.pending = new PendingReveal(
      (id) => this.find(id),
      (replay) => options.showReplay(replay),
    );
  }

  openScoreLink(): void {
    openScoreLinkDialog({
      api: this.api,
      reveal: (id, closed) => this.pending.wait(id, closed),
      play: (replay) => {
        if (replay.difficulty !== null) this.options.play(replay.difficulty, replay);
      },
    });
  }

  /** The library was listed again. */
  listed(): void {
    this.pending.listed();
  }

  dispose(): void {
    this.api.dispose();
    this.leaderboard.dispose();
    this.pending.settle(null);
  }

  private find(id: string): IndexedReplay | null {
    return this.options.replays().find((replay) => replay.id === id) ?? null;
  }
}
