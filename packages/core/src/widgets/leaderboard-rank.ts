/**
 * How a place on the leaderboard becomes the rank a row shows: the one rule for the live
 * leaderboard widget, the following leaderboard of a style pack, the place a scene's card names
 * and the place at the end of a play, and the one way a rank is written as text.
 */

/** What the text of a rank says where the rank is not known. */
const NO_RANK_TEXT = '—';

/**
 * The rank of a row that has `place` rows above it (its 0-based place): 1 for the first, null
 * where the place is not known (below every row of a board that came back full, where unseen
 * scores may rank above).
 */
export function rankOfPlace(place: number, known: boolean): number | null {
  return known ? place + 1 : null;
}

/** A rank as text: the number, or {@link NO_RANK_TEXT} where there is none. */
export function rankText(rank: number | null): string {
  return rank === null ? NO_RANK_TEXT : String(rank);
}
