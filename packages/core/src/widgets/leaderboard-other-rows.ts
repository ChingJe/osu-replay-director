/**
 * How strongly the rows of a leaderboard other than the play's show (the `Other rows` option of
 * the application's own sets, in per cent). A new leaderboard dims them by its set's default; one
 * stored before the option existed drew them as they were, so a missing value means no dimming.
 */

/** The key of the option. */
export const OTHER_ROWS_KEY = 'otherRows';

/** The value that leaves the other rows as they are: what a leaderboard stored without the option has. */
export const OTHER_ROWS_UNDIMMED = 100;

/**
 * The key of the option of the Arc leaderboard that says how its other rows are dimmed: `rows`
 * (the whole row, by `Other rows`) or `earlier`, as the versions before `Other rows` drew them
 * (the name and the pp at 0.82 and nothing else). A leaderboard stored before the options existed
 * has `earlier`; the editor does not offer it, and Reset options or a new look brings `rows`.
 */
export const OTHER_ROWS_LOOK_KEY = 'otherRowsLook';

/** The values of {@link OTHER_ROWS_LOOK_KEY}. */
export const OTHER_ROWS_LOOKS = { rows: 'rows', earlier: 'earlier' } as const;
