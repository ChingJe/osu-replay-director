/**
 * The places of the play's row on the leaderboard over a play, for a leaderboard that follows
 * the play: they depend on the website's answers and the pp, which are loaded after the play, so
 * they are made when the first frame asks with those known, and again for another leaderboard.
 */

import type { PlayRecord } from '../../hud/play-record.ts';
import type { PlaceInputs } from '../../widgets/leaderboard-places.ts';
import {
  leaderboardPlaces,
  placeInputs,
  samePlaceInputs,
} from '../../widgets/leaderboard-places.ts';
import { PlaceTimeline } from './follow-places.ts';
import type { PlaceSource } from './play-data.ts';

/**
 * The timeline of the places for a play, from the sources of the frame that asks: null until
 * the leaderboard is known, then made once for it. Loading more of the sources (the pictures)
 * makes new sources of the same leaderboard: its places stay as they were.
 */
export function leaderboardPlaceSource(record: PlayRecord): PlaceSource {
  let made: { inputs: PlaceInputs; timeline: PlaceTimeline } | null = null;
  return (sources) => {
    const inputs = sources === null ? null : placeInputs(sources);
    if (sources === null || inputs === null) return null;
    if (made === null || !samePlaceInputs(made.inputs, inputs)) {
      made = { inputs, timeline: new PlaceTimeline(leaderboardPlaces(sources, record)) };
    }
    return made.timeline;
  };
}
