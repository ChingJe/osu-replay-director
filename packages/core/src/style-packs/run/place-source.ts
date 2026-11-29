/**
 * The places of the play's row on the leaderboard over a play, for a leaderboard that follows
 * the play: they depend on the website's answers and the pp, which are loaded after the play, so
 * they are made when the first frame asks with those known, and again for another leaderboard.
 */

import type { PlayRecord } from '../../hud/play-record.ts';
import { leaderboardPlaces } from '../../widgets/leaderboard-places.ts';
import type { WidgetSources } from '../../widgets/widget-data.ts';
import { PlaceTimeline } from './follow-places.ts';
import type { PlaceSource } from './play-data.ts';

/** What the places are made from: the same inputs give the same places. */
interface Basis {
  readonly board: object;
  readonly scores: unknown;
  readonly limits: unknown;
  readonly order: string;
  readonly performance: unknown;
  readonly failedAt: number | null;
  readonly client: string;
}

function basisOf(sources: Readonly<WidgetSources>): Basis | null {
  const board = sources.leaderboard;
  if (board === null) return null;
  return {
    board,
    scores: board.scores,
    limits: board.limits,
    order: board.order,
    performance: sources.performance,
    failedAt: sources.markedFailTime,
    client: sources.client,
  };
}

function same(a: Basis, b: Basis): boolean {
  return (
    a.board === b.board &&
    a.scores === b.scores &&
    a.limits === b.limits &&
    a.order === b.order &&
    a.performance === b.performance &&
    a.failedAt === b.failedAt &&
    a.client === b.client
  );
}

/**
 * The timeline of the places for a play, from the sources the playback has now (`sources` is
 * read at each ask): null until the leaderboard is known, then made once for it. Loading more
 * of the sources (the pictures) makes new sources of the same leaderboard: its places stay as
 * they were.
 */
export function leaderboardPlaceSource(
  sources: () => Readonly<WidgetSources> | null,
  record: PlayRecord,
): PlaceSource {
  let made: { basis: Basis; timeline: PlaceTimeline } | null = null;
  return () => {
    const current = sources();
    const basis = current === null ? null : basisOf(current);
    if (current === null || basis === null) return null;
    if (made === null || !same(made.basis, basis)) {
      made = { basis, timeline: new PlaceTimeline(leaderboardPlaces(current, record)) };
    }
    return made.timeline;
  };
}
