/**
 * Makes the playback's leaderboards follow the project while the studio edits it: when a clip
 * that shows the play's place (or the thumbnail) asks for a board the playback has not loaded, the
 * boards are loaded (`WidgetFeed.ensure`) shortly after the last change, without reopening the
 * playback. Only the requests no board has made are sent: clips with the same filter share the
 * answer, and the order and the size only sort and cut it. What is compared is what the feed has,
 * not what the project asked last: a load that was dropped (no playback yet) or failed is tried
 * again at the next change, and a playback opened with another project is brought to the
 * studio's. The clips' boards are kept apart from the thumbnail's: a change of which boards are the
 * clips' changes whose picture a library replay's row shows, so it is brought to the feed too.
 */

import type { CardPlaceJudge } from '@ord/core';
import { debounced } from '../../playback/leaderboard-reload.ts';
import type { BoardsWanted } from '../../playback/project-boards.ts';
import type { WidgetFeed } from '../../playback/widget-sources.ts';

/** How long after the last change the leaderboard is loaded again, ms. */
const LEADERBOARD_RELOAD_DELAY_MS = 400;

/** How many times a load waits for a playback to appear, one delay apart. */
const FEED_WAIT_TRIES = 50;

export interface LeaderboardFollowParts {
  /**
   * The boards the project and its thumbnail currently ask for, the clips' apart from the
   * thumbnail's (`projectBoards`): only the clips' are matched with the library's replays.
   */
  boards(drawsPlace?: CardPlaceJudge): BoardsWanted;
  /** The feed of the playback that is shown now; null when there is none. */
  feed(): Pick<WidgetFeed, 'ensure' | 'leaderboardAsked'> | null;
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
    if (feed?.leaderboardAsked(this.parts.boards())) return;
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
    if (feed.leaderboardAsked(this.parts.boards())) return;
    // What the cards draw is worked out from the play's data, once the playback has settled.
    feed
      .ensure((drawsPlace) => this.parts.boards(drawsPlace))
      .catch(this.parts.failed ?? console.error);
  }
}
