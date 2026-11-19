/**
 * Makes the playback's leaderboard follow the project's layout while the studio edits it: when
 * the order or the mods filter of the leaderboard changes, the leaderboard is loaded again
 * (`WidgetFeed.reloadLeaderboard`) shortly after the last change, without reopening the
 * playback.
 */

import type { VideoLayout } from '@ord/core';
import { debounced, leaderboardQueryKey } from '../playback/leaderboard-reload.ts';
import { readLeaderboardQuery } from '../playback/widget-sources.ts';
import type { WidgetFeed } from '../playback/widget-sources.ts';

/** How long after the last change the leaderboard is loaded again, ms. */
export const LEADERBOARD_RELOAD_DELAY_MS = 400;

export interface LeaderboardFollowParts {
  /** The layout as the project has it now. */
  layout(): Readonly<VideoLayout>;
  /** The feed of the playback that is shown now; null when there is none. */
  feed(): Pick<WidgetFeed, 'reloadLeaderboard'> | null;
  /** Called with what a load that failed threw. */
  failed?(error: unknown): void;
  /** Defaults to {@link LEADERBOARD_RELOAD_DELAY_MS}. */
  delayMs?: number;
}

export class LeaderboardFollow {
  /** The key of the query the layout asked for at the last change. */
  private seen: string;
  private readonly reload: ReturnType<typeof debounced>;
  private readonly parts: LeaderboardFollowParts;

  constructor(parts: LeaderboardFollowParts) {
    this.parts = parts;
    this.seen = leaderboardQueryKey(readLeaderboardQuery(parts.layout()).query);
    this.reload = debounced(() => this.run(), parts.delayMs ?? LEADERBOARD_RELOAD_DELAY_MS);
  }

  /** The project changed: asks for the leaderboard again when what it lists or its order did. */
  changed(): void {
    const { query } = readLeaderboardQuery(this.parts.layout());
    const key = leaderboardQueryKey(query);
    if (key === this.seen) return;
    this.seen = key;
    this.reload();
  }

  /** Stops: a load waiting for the delay is dropped. */
  dispose(): void {
    this.reload.cancel();
  }

  private run(): void {
    const { query, problems } = readLeaderboardQuery(this.parts.layout());
    for (const problem of problems) console.warn(problem);
    this.parts
      .feed()
      ?.reloadLeaderboard(query)
      .catch(this.parts.failed ?? console.error);
  }
}
