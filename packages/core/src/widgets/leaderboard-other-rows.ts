/**
 * How strongly the rows of a leaderboard other than the play's show (the `Other rows` option of
 * the application's own sets, in per cent). A new leaderboard dims them by its set's default; one
 * stored before the option existed drew them as they were, so a missing value means no dimming.
 */

/** The key of the option. */
export const OTHER_ROWS_KEY = 'otherRows';

/** The value that leaves the other rows as they are: what a leaderboard stored without the option has. */
export const OTHER_ROWS_UNDIMMED = 100;
