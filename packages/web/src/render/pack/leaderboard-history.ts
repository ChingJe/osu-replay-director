/**
 * How the rows of the leaderboard change over a play, for the style packs that move their rows
 * (`repeat.move`): the rows (as `leaderboard.rows` has them) at each time the live row takes a
 * new place. The website's answers are not there from the start, so the history is made when
 * the first frame asks for it with the leaderboard known, and kept while it is the same.
 */

import { leaderboardMoments, widgetFrameAt } from '@ord/core';
import type { ListHistory, ListHistorySource, PlayRecord, WidgetSources } from '@ord/core';
import { leaderboardRowItems } from './leaderboard-items.ts';

/** The rows of the leaderboard at each moment the live row has a new place; null without one. */
export function leaderboardHistory(
  sources: Readonly<WidgetSources>,
  record: PlayRecord,
): ListHistory | null {
  const moments = leaderboardMoments(sources, record);
  if (moments.length === 0) return null;
  return {
    times: moments.map((moment) => moment.time),
    states: moments.map((moment) => {
      const board = widgetFrameAt(sources, moment.live, moment.time).leaderboard;
      return board === null ? [] : leaderboardRowItems(board.rows, sources, record.client);
    }),
  };
}

/**
 * The history of `leaderboard.rows` for a play, from the sources the playback has now (`sources`
 * is read at each ask): null until the leaderboard is known, then made once for it.
 */
export function leaderboardHistorySource(
  sources: () => Readonly<WidgetSources> | null,
  record: PlayRecord,
): ListHistorySource {
  let made: { board: object; history: ListHistory | null } | null = null;
  return () => {
    const current = sources();
    const board = current?.leaderboard;
    if (current == null || board == null) return null;
    // The pictures arriving make new sources of the same leaderboard: its rows stay as they were.
    if (made === null || made.board !== board) {
      made = { board, history: leaderboardHistory(current, record) };
    }
    return made.history;
  };
}
