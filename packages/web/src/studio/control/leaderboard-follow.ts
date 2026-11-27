/**
 * Makes the playback's leaderboard follow the project's time line while the studio edits it: when
 * the order or the mods filter of the leaderboard changes, the leaderboard is loaded again
 * (`WidgetFeed.reloadLeaderboard`) shortly after the last change, without reopening the
 * playback. What is compared is what the feed shows, not what the time line asked last: a load that
 * was dropped (no playback yet) or failed is tried again at the next change, and a playback
 * opened with another time line is brought to the studio's.
 */

import type { EditTimeline } from '@ord/core/edit';
import { debounced } from '../../playback/leaderboard-reload.ts';
import { readLeaderboardQuery } from '../../playback/widget-sources.ts';
import type { WidgetFeed } from '../../playback/widget-sources.ts';

/** How long after the last change the leaderboard is loaded again, ms. */
export const LEADERBOARD_RELOAD_DELAY_MS = 400;

/** How many times a load waits for a playback to appear, one delay apart. */
const FEED_WAIT_TRIES = 50;

export interface LeaderboardFollowParts {
  /** The time line as the project has it now. */
  timeline(): Readonly<Pick<EditTimeline, 'video'>>;
  /** The feed of the playback that is shown now; null when there is none. */
  feed(): Pick<WidgetFeed, 'reloadLeaderboard' | 'leaderboardAsked'> | null;
  /** Called with what a load that failed threw. */
  failed?(error: unknown): void;
  /** Defaults to {@link LEADERBOARD_RELOAD_DELAY_MS}. */
  delayMs?: number;
}

export class LeaderboardFollow {
  private readonly reload: ReturnType<typeof debounced>;
  private readonly parts: LeaderboardFollowParts;
  /** How many times a load found no playback to load for. */
  private waited = 0;

  constructor(parts: LeaderboardFollowParts) {
    this.parts = parts;
    this.reload = debounced(() => this.run(), parts.delayMs ?? LEADERBOARD_RELOAD_DELAY_MS);
  }

  /**
   * The project changed (or the studio was built): asks for the leaderboard again when the one
   * the playback shows is not the one the time line names.
   */
  changed(): void {
    const feed = this.parts.feed();
    if (feed?.leaderboardAsked(readLeaderboardQuery(this.parts.timeline()).query)) return;
    this.waited = 0;
    this.reload();
  }

  /** Stops: a load waiting for the delay is dropped. */
  dispose(): void {
    this.reload.cancel();
  }

  private run(): void {
    const feed = this.parts.feed();
    if (feed === null) {
      // The playback is being replaced: looks again shortly, so that the load is not lost.
      if (++this.waited < FEED_WAIT_TRIES) this.reload();
      return;
    }
    const { query, problems } = readLeaderboardQuery(this.parts.timeline());
    if (feed.leaderboardAsked(query)) return;
    for (const problem of problems) console.warn(problem);
    feed.reloadLeaderboard(query).catch(this.parts.failed ?? console.error);
  }
}
