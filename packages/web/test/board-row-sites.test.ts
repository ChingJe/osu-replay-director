/**
 * Where the rows of a leaderboard are drawn, read from the nodes a style made for the items of
 * `leaderboard.rows`: what the monitor picks a row by.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FrameNode, LeaderboardRow, RulesClient } from '@ord/core';
import {
  drawnRows,
  drawnRowsKey,
  drawnRowsOf,
  registerDrawnRows,
  registerRowSites,
  rowSites,
  rowSitesOf,
} from '../src/render/pack/board-row-sites.ts';
import { leaderboardRowItems } from '../src/render/pack/leaderboard-items.ts';

const CLIENT = { name: 'stable' } as unknown as RulesClient;
const row = (id: LeaderboardRow['id'], live = false): LeaderboardRow =>
  ({
    rank: 1,
    id,
    username: 'Someone',
    userId: live ? null : 7,
    pp: 100,
    score: 100,
    total: 1000,
    accuracy: 0.98,
    maxCombo: 100,
    misses: 0,
    mods: [],
    grade: 'S',
    live,
  }) as unknown as LeaderboardRow;

/** A node at (10, y) of its parent, 100 x 20, made for `item`. */
const node = (y: number, item?: unknown, extra: object = {}): FrameNode =>
  ({
    type: 'group',
    id: null,
    x: 10,
    y,
    width: 100,
    height: 20,
    originX: 0,
    originY: 0,
    scaleX: 1,
    scaleY: 1,
    children: [],
    ...(item === undefined ? {} : { item }),
    ...extra,
  }) as unknown as FrameNode;

describe('the rows drawn', () => {
  it('are the nodes made for the items of the rows, as fractions of the box', () => {
    const items = leaderboardRowItems([row('s:1'), row('s:2')], null, CLIENT);
    // A follow's window makes a copy of each row it draws: the copy is the row all the same.
    const list = rowSitesOf([node(0, items[0]), node(30, { ...items[1] })], {
      width: 200,
      height: 100,
    });
    expect(list).toEqual([
      { id: 's:1', x: 0.05, y: 0, w: 0.5, h: 0.2 },
      { id: 's:2', x: 0.05, y: 0.3, w: 0.5, h: 0.2 },
    ]);
  });

  it('are found inside the groups, placed by their offset and scale, and counted by their outermost node', () => {
    const [item, inner] = leaderboardRowItems([row('s:1'), row('s:2')], null, CLIENT);
    const inside = node(0, item, { children: [node(5, inner)] });
    const holder = node(40, undefined, { x: 0, scaleX: 0.5, scaleY: 0.5, children: [inside] });
    const list = rowSitesOf([holder], { width: 200, height: 100 });
    // The nested node belongs to the row that holds it; the holder scales the row to half.
    expect(list).toEqual([{ id: 's:1', x: 0.025, y: 0.4, w: 0.25, h: 0.1 }]);
  });

  it('leave out the play’s own row, nodes of other lists and a box with no size', () => {
    const [live] = leaderboardRowItems([row(undefined, true)], null, CLIENT);
    const box = { width: 200, height: 100 };
    expect(rowSitesOf([node(0, live), node(30, { other: 1 }), node(60)], box)).toEqual([]);
    expect(rowSitesOf([node(0, live)], { width: 0, height: 0 })).toEqual([]);
  });
});

describe('the rows listed for a look', () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    while (stops.length > 0) stops.pop()!();
  });

  it('are those of the views alive, and none after they are let go', () => {
    const site = { id: 's:1', x: 0, y: 0, w: 1, h: 1 } as const;
    expect(rowSites('look')).toEqual([]);
    stops.push(registerRowSites('look', () => [site]));
    expect(rowSites('look')).toEqual([site]);
    expect(rowSites('other')).toEqual([]);
    stops.pop()!();
    expect(rowSites('look')).toEqual([]);
  });
});

describe('the board a style drew from', () => {
  it('lists the rows as the style has them: id, place, name and the value of the board’s order', () => {
    const items = leaderboardRowItems(
      [
        { ...row('s:1'), rank: 2 },
        { ...row(undefined, true), rank: 1, pp: 55.5, total: 4000 },
      ],
      null,
      CLIENT,
    );
    expect(drawnRowsOf(items, 'pp')).toEqual([
      { id: 's:1', live: false, rank: 2, name: 'Someone', value: 100 },
      { id: undefined, live: true, rank: 1, name: 'Someone', value: 55.5 },
    ]);
    expect(drawnRowsOf(items, 'score')!.map((entry) => entry.value)).toEqual([1000, 4000]);
    expect(drawnRowsOf(null, 'pp')).toBeNull();
  });

  it('tells a list when the places or the value of the play it would read are others', () => {
    const board = [
      { id: 's:1' as const, live: false, rank: 1, name: 'A', value: 300 },
      { id: undefined, live: true, rank: 2, name: 'Me', value: 120.5 },
    ];
    const key = drawnRowsKey(board);
    expect(drawnRowsKey(board.map((row) => ({ ...row })))).toBe(key);
    // No board yet (it is made again after a change of its rows), then the board.
    expect(drawnRowsKey(null)).toBeNull();
    expect(key).not.toBeNull();
    // Another place, another value of the play, a row more.
    expect(drawnRowsKey([board[0]!, { ...board[1]!, rank: 1 }])).not.toBe(key);
    expect(drawnRowsKey([board[0]!, { ...board[1]!, value: 130 }])).not.toBe(key);
    expect(drawnRowsKey([...board, { ...board[0]!, id: 'a:x', rank: 3 }])).not.toBe(key);
    // The value of another row is not read from the board by the list (it is the row's own).
    expect(drawnRowsKey([{ ...board[0]!, value: 301 }, board[1]!])).toBe(key);
  });

  it('is listed for a look while a view draws it, the first view that draws one answering', () => {
    const stops = [
      registerDrawnRows('look', () => null),
      registerDrawnRows('look', () => [{ id: 's:1', live: false, rank: 1, name: 'A', value: 1 }]),
    ];
    expect(drawnRows('look')!.map((entry) => entry.name)).toEqual(['A']);
    expect(drawnRows('other')).toBeNull();
    for (const stop of stops) stop();
    expect(drawnRows('look')).toBeNull();
  });
});
