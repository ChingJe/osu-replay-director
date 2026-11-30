/**
 * How many of the scores the osu! API gave a leaderboard lists: the first 50 or the first 100 (the
 * most the API gives of a leaderboard). The play's place is its position among those, so the
 * choice decides how far down the board a play has to be to fall off it. Like what the board
 * ranks by, every leaderboard of a video follows the first one's choice, and an element stored
 * without the option lists 100.
 */

import { LEADERBOARD_SIZE } from '../api-osu.ts';

/** The sizes a leaderboard can have. */
export const LEADERBOARD_SIZES = [50, LEADERBOARD_SIZE] as const;

export type LeaderboardSize = (typeof LEADERBOARD_SIZES)[number];

/** What a new leaderboard, and one stored without the option, lists. */
export const DEFAULT_LEADERBOARD_SIZE: LeaderboardSize = LEADERBOARD_SIZE;

/** The key of the option that holds the size (a text of the number: 50 or 100). */
export const LEADERBOARD_SIZE_KEY = 'boardSize';

/** The size a stored option value names; the default for anything that is no size. */
export function leaderboardSizeFrom(value: unknown): LeaderboardSize {
  const size = typeof value === 'string' ? Number(value) : value;
  return LEADERBOARD_SIZES.find((choice) => choice === size) ?? DEFAULT_LEADERBOARD_SIZE;
}
