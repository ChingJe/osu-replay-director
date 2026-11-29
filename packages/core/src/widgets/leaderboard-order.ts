/**
 * How a leaderboard element ranks, and what an element that does not say ranks by. A new
 * leaderboard ranks by pp. An element stored by an earlier version that has no `order` ranked by
 * score (that was the default then), so a missing `order` still means score: the options are
 * stored in full, and a missing one is only seen in data written by hand or by a version that did
 * not have the option.
 */

import type { LeaderboardOrder } from './widget-data.ts';

/** What the leaderboard ranks by when nothing says: what a new leaderboard element has. */
export const DEFAULT_LEADERBOARD_ORDER: LeaderboardOrder = 'pp';

/** What an element stored without an `order` ranks by. */
export const MISSING_LEADERBOARD_ORDER: LeaderboardOrder = 'score';

/** How the leaderboard element with `options` ranks: its `order`, or by score when it has none. */
export function leaderboardOrderOf(options: Readonly<Record<string, unknown>>): LeaderboardOrder {
  return options.order === DEFAULT_LEADERBOARD_ORDER
    ? DEFAULT_LEADERBOARD_ORDER
    : MISSING_LEADERBOARD_ORDER;
}
