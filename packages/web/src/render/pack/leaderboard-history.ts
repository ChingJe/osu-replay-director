/**
 * How the rows of the leaderboard change over a play, for the style packs that move their rows
 * (`repeat.move`): the rows (as `leaderboard.rows` has them) at each time the live row takes a
 * new place. The website's answers are not there from the start, so the history is made when
 * the first frame asks for it with the leaderboard known, and kept while it is the same.
 */

import { boardViewKey, leaderboardMoments, STYLE_PACK_LIMITS, widgetFrameAt } from '@ord/core';
import type {
  BoardQuery,
  Item,
  ListHistory,
  ListHistorySource,
  PlayRecord,
  PlayerOverrides,
  WidgetSources,
} from '@ord/core';
import { leaderboardRowItems } from './leaderboard-items.ts';

/**
 * The row `row` as an item of the history. Where its mods are in the list of the rows' mods is
 * the frame's own (the rows of a state are not the rows of the frame), so the item has no
 * `modStart`, `modEnd` or `hasModIcons`; the places of a moving list are told by what names a row.
 */
function historyItem(
  row: Parameters<typeof leaderboardRowItems>[0][number],
  sources: Readonly<WidgetSources>,
  record: PlayRecord,
  player: Readonly<PlayerOverrides> | undefined,
): Item {
  const {
    modStart: _start,
    modEnd: _end,
    hasModIcons: _icons,
    ...item
  } = leaderboardRowItems([row], sources, record.client, player)[0]!;
  return item;
}

/** The most histories kept at once. */
const MAX_KEPT = 32;

/**
 * The rows of the leaderboard at each moment the live row has a new place; null without one.
 * A website row has the same item in every state where it has the same rank (it has one of two:
 * the live row is above it or below it), so each is made once and the states share it: a play
 * with thousands of changes holds a few hundred items, not a hundred for each. The items are
 * named as the asking element draws them, with its `player` values, so a style that moves rows by
 * name finds the same row in the history and in the frame.
 */
export function leaderboardHistory(
  sources: Readonly<WidgetSources>,
  record: PlayRecord,
  query: Readonly<BoardQuery>,
  player?: Readonly<PlayerOverrides>,
): ListHistory | null {
  const moments = leaderboardMoments(sources, record, query);
  if (moments.length === 0) return null;
  const shared = new Map<string, Item>();
  return {
    times: moments.map((moment) => moment.time),
    states: moments.map((moment) => {
      const board = widgetFrameAt(sources, moment.live, moment.time).board(query);
      if (board === null) return [];
      const items = board.rows.flatMap((row) => {
        if (row.live) return [historyItem(row, sources, record, player)];
        // The row's id tells rows of one name apart (the rows a clip added have no player).
        const key = `${row.id}|${row.userId}|${row.username}|${row.rank}`;
        let item = shared.get(key);
        if (item === undefined) {
          item = historyItem(row, sources, record, player);
          shared.set(key, item);
        }
        return [item];
      });
      return items.slice(0, STYLE_PACK_LIMITS.leaderboardRows);
    }),
  };
}

/**
 * The history of `leaderboard.rows` for a play, from the sources the playback has now (`sources`
 * is read at each ask), for the board the asking element ranks the play among: null until the
 * leaderboard is known, then made once for it (once for each board asked for).
 */
export function leaderboardHistorySource(
  sources: () => Readonly<WidgetSources> | null,
  record: PlayRecord,
): ListHistorySource {
  const made = new Map<string, { board: object; history: ListHistory | null }>();
  return (query, player) => {
    const current = sources();
    const board = current?.boards(query);
    if (current == null || board == null) return null;
    // The pictures arriving make new sources of the same leaderboard: its rows stay as they were.
    const key = `${boardViewKey(query)}|${player === undefined ? '' : JSON.stringify(player)}`;
    const kept = made.get(key);
    if (kept !== undefined && kept.board === board) return kept.history;
    const history = leaderboardHistory(current, record, query, player);
    // Every edit of a leaderboard's rows is another board: the oldest are let go.
    if (made.size >= MAX_KEPT) made.clear();
    made.set(key, { board, history });
    return history;
  };
}
