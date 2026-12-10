/**
 * What a leaderboard ranks by when nothing says: a new leaderboard ranks by pp. (An element stored
 * by an earlier version that had no `order` ranked by score; the upgrade of what it stored writes
 * that into it once, see `project-format/added-options.ts`.)
 */

import type { LeaderboardOrder } from './widget-data.ts';

/** What the leaderboard ranks by when nothing says: what a new leaderboard element has. */
export const DEFAULT_LEADERBOARD_ORDER: LeaderboardOrder = 'pp';

/** `value` when it is a way to rank, else `fallback`. */
export function leaderboardOrderOf(value: unknown, fallback: LeaderboardOrder): LeaderboardOrder {
  return value === 'pp' || value === 'score' ? value : fallback;
}
