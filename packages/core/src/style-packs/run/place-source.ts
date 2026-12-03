/**
 * The places of the play's row on the leaderboard over a play, for a leaderboard that follows
 * the play: they depend on the website's answers and the pp, which are loaded after the play, so
 * they are made when the first frame asks with those known, and again for another leaderboard.
 */

import type { PlayRecord } from '../../hud/play-record.ts';
import { boardViewKey } from '../../widgets/board-query.ts';
import type { PlaceInputs } from '../../widgets/leaderboard-places.ts';
import {
  leaderboardPlaces,
  placeInputs,
  samePlaceInputs,
} from '../../widgets/leaderboard-places.ts';
import { PlaceTimeline } from './follow-places.ts';
import type { PlaceSource } from './play-data.ts';

/** The most timelines kept at once. */
const MAX_KEPT = 32;

/**
 * The timeline of the places for a play, from the sources of the frame that asks and the board
 * the asking element ranks the play among: null until the leaderboard is known, then made once for
 * it (one for each board asked for). Loading more of the sources (the pictures)
 * makes new sources of the same leaderboard: its places stay as they were.
 */
export function leaderboardPlaceSource(record: PlayRecord): PlaceSource {
  const made = new Map<string, { inputs: PlaceInputs; timeline: PlaceTimeline }>();
  return (sources, query) => {
    const inputs = sources === null ? null : placeInputs(sources, query);
    if (sources === null || inputs === null) return null;
    const key = boardViewKey(query);
    const kept = made.get(key);
    if (kept !== undefined && samePlaceInputs(kept.inputs, inputs)) return kept.timeline;
    const timeline = new PlaceTimeline(leaderboardPlaces(sources, record, query));
    // Every edit of a leaderboard's rows is another board: the oldest are let go.
    if (made.size >= MAX_KEPT) made.clear();
    made.set(key, { inputs, timeline });
    return timeline;
  };
}
