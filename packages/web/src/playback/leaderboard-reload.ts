/**
 * Keeps a playback's leaderboard in step with the time line while it plays: when the time line asks
 * for another order, size or mods filter, the leaderboard is loaded again without reopening
 * the playback. A load takes a while (a filtered leaderboard is up to thirty requests), so only
 * the newest ask is ever shown: an older, slower load never overwrites a newer one.
 */

import { effectiveModsFilter } from '@ord/core';
import type { LeaderboardQuery } from './online-play.ts';

/**
 * What names a query for the purpose of loading: its order, its size and the part of the filter
 * that counts. (The size does not change what is asked of the website, but the leaderboard shown
 * is made of it: a load for a new size is answered from what the API client kept.)
 */
export function leaderboardQueryKey(query: Readonly<LeaderboardQuery>): string {
  return JSON.stringify([query.order, query.size, effectiveModsFilter(query.mods)]);
}

/**
 * Loads the leaderboard for a query and hands the newest result to `show`. `R` is what one load
 * gives.
 */
export class LeaderboardLoads<R> {
  private token = 0;
  /** The load in flight (the newest), if any. */
  private running: { key: string; done: Promise<void> } | null = null;
  /** The key of what is shown now. */
  private shown: string | null = null;

  private readonly load: (query: Readonly<LeaderboardQuery>) => Promise<R>;
  private readonly show: (query: Readonly<LeaderboardQuery>, result: R) => void;

  constructor(
    load: (query: Readonly<LeaderboardQuery>) => Promise<R>,
    show: (query: Readonly<LeaderboardQuery>, result: R) => void,
  ) {
    this.load = load;
    this.show = show;
  }

  /** The leaderboard that is shown was loaded for `query` (the first load of a playback). */
  loadedFor(query: Readonly<LeaderboardQuery>): void {
    this.shown = leaderboardQueryKey(query);
  }

  /** Whether the leaderboard shown is the one `query` names and no other load is running. */
  isShown(query: Readonly<LeaderboardQuery>): boolean {
    return this.running === null && this.shown === leaderboardQueryKey(query);
  }

  /**
   * Whether the leaderboard is, or is being loaded to be, the one `query` names: nothing more
   * needs asking for it. A load of another query in flight does not count (asking again
   * replaces it).
   */
  isAsked(query: Readonly<LeaderboardQuery>): boolean {
    const key = leaderboardQueryKey(query);
    return this.running === null ? this.shown === key : this.running.key === key;
  }

  /**
   * Brings the leaderboard to `query`. Resolves when the newest ask is shown: an ask that a newer
   * one replaced resolves with that one's result, never shows its own. Asking for what is shown,
   * or what is being loaded, loads nothing more.
   */
  request(query: Readonly<LeaderboardQuery>): Promise<void> {
    const key = leaderboardQueryKey(query);
    if (this.running?.key === key) return this.running.done;
    // A newer ask: whatever is in flight is out of date from now on.
    const token = ++this.token;
    if (this.shown === key) {
      this.running = null;
      return Promise.resolve();
    }
    const done = this.load(query).then(
      (result) => {
        if (token !== this.token) return this.newest();
        this.shown = key;
        this.running = null;
        this.show(query, result);
        return undefined;
      },
      (error: unknown) => {
        if (token !== this.token) return this.newest();
        this.running = null;
        throw error;
      },
    );
    this.running = { key, done };
    return done;
  }

  /** Waits for the newest load that is running (a replaced one hands over to it). */
  private newest(): Promise<void> {
    return this.running?.done ?? Promise.resolve();
  }
}

/**
 * Calls `run` once, `delayMs` after the last call of the returned function (a burst of calls, such
 * as a button clicked quickly, makes one); `cancel` drops a call that is waiting.
 */
export function debounced(run: () => void, delayMs: number): { (): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const call = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      run();
    }, delayMs);
  };
  call.cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return call;
}
