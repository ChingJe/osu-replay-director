/**
 * Whether the cards of a project draw the play's place, worked out when a playback is loaded:
 * from the play's scene data as it is before any board is loaded (what a card's place is among
 * the boards is what the judgement replaces, so it does not need them). The boards of the cards
 * that draw none are then not asked of the website.
 */

import type { CardPlaceJudge } from '@ord/core';
import type { CardPlacesInput } from '../playback/playback-setup.ts';
import { playSceneInput } from '../export/scene-play.ts';
import { buildSceneData } from '../scenes/build-scene-data.ts';
import { cardPlaceJudge } from '../scenes/card-places.ts';

/** The judgement from what the playback has of `input`'s play; undefined when it cannot be made. */
export function cardPlacesOfPlay(input: CardPlacesInput): CardPlaceJudge | undefined {
  const data = buildSceneData({
    widgets: input.sources,
    // No board: the place is the judgement's own.
    board: null,
    ...playSceneInput({ play: input.play, result: input.result }),
    onlineBeatmap: input.online.beatmap,
    // The best scores are not asked for to judge the cards (that would be a request of the
    // website the playback did not make): an empty list is the answer that never leaves out a
    // card that draws its place, since the play then counts among them.
    topPlays: [],
    pictures: [],
  });
  return cardPlaceJudge(data);
}
