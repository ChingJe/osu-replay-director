/**
 * The pure parts of the inspector's Rows list: when the list is made again, where the replay's own
 * row stands in it, where it is scrolled to, and what typing into a field of a row means.
 */
import { describe, expect, it } from 'vitest';
import type { BoardQuery } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import { dayText, parseDay, parseMods, sameDay } from '../src/studio/panel/row-field-rules.ts';
import {
  RowsListCache,
  keptScroll,
  listDeps,
  withLive,
} from '../src/studio/panel/rows-list-cache.ts';

const QUERY: BoardQuery = {
  order: 'pp',
  size: 100,
  mods: { kind: 'any' },
} as unknown as BoardQuery;
const clip = (): ElementClip =>
  ({
    id: 'a',
    kind: 'element',
    type: 'leaderboard',
    styleId: 'builtin:leaderboard.arc',
    options: {},
  }) as unknown as ElementClip;
const CTX = { boardsVersion: 1, rowPictures: { key: null, playerId: null, avatarUrl: () => null } };
const fresh = (list: object) => list as HTMLElement;

describe('the lists of scores of different kinds', () => {
  it('are kept apart: making one leaves the other as it was', () => {
    const cache = new RowsListCache();
    let made = 0;
    const make = () => fresh({ n: ++made });
    const rows = cache.get(['a'], make);
    const top = cache.get(['a'], make, 'topPlays');
    expect(top).not.toBe(rows);
    // The same dependencies in each give each its own list back, not the one made last.
    expect(cache.get(['a'], make)).toBe(rows);
    expect(cache.get(['a'], make, 'topPlays')).toBe(top);
    expect(made).toBe(2);
    expect(cache.get(['b'], make, 'topPlays')).not.toBe(top);
    expect(cache.get(['a'], make)).toBe(rows);
  });
});

describe('the list of rows', () => {
  it('is the same list while nothing it shows changes, and made again when something does', () => {
    const cache = new RowsListCache();
    let made = 0;
    const make = () => fresh({ n: ++made });
    const board = clip();
    const views = [{ clip: board, query: QUERY }];
    const first = cache.get(listDeps(views, CTX, [], 3), make);
    expect(cache.get(listDeps(views, CTX, [], 3), make)).toBe(first);
    // Another place of the replay's row, another selection, other scores: each makes it again.
    expect(cache.get(listDeps(views, CTX, [], 4), make)).not.toBe(first);
    const again = cache.get(listDeps(views, CTX, ['s:1'], 4), make);
    expect(again).not.toBe(first);
    expect(cache.get(listDeps(views, { ...CTX, boardsVersion: 2 }, ['s:1'], 4), make)).not.toBe(
      again,
    );
    expect(made).toBe(4);
  });

  it('is made again for a restyle, a new setting or typed values that keep the clip object', () => {
    const board = clip();
    const views = [{ clip: board, query: QUERY }];
    const before = listDeps(views, CTX, [], 1);
    const differs = (change: () => void): void => {
      const cache = new RowsListCache();
      let made = 0;
      const first = cache.get(before, () => fresh({ n: ++made }));
      change();
      expect(cache.get(listDeps(views, CTX, [], 1), () => fresh({ n: ++made }))).not.toBe(first);
    };
    differs(() => {
      board.styleId = 'builtin:leaderboard.classic';
    });
    differs(() => {
      board.options = { rows: 3 };
    });
    differs(() => {
      board.player = { name: 'Typed' };
    });
    differs(() => {
      board.rows = { edits: { 's:1': { shown: false } }, added: [] };
    });
    differs(() => {
      views[0] = { clip: board, query: { ...QUERY, size: 50 } };
    });
  });
});

describe('the replay’s row among the lines', () => {
  const rows = [{ shown: true }, { shown: false }, { shown: true }, { shown: true }];
  const lines = ['a', 'b', 'c', 'd'];

  it('is after as many shown rows as its place says, and the hidden rows keep theirs', () => {
    expect(withLive(rows, lines, 'LIVE', 1)).toEqual(['LIVE', 'a', 'b', 'c', 'd']);
    expect(withLive(rows, lines, 'LIVE', 2)).toEqual(['a', 'LIVE', 'b', 'c', 'd']);
    expect(withLive(rows, lines, 'LIVE', 3)).toEqual(['a', 'b', 'c', 'LIVE', 'd']);
    expect(withLive(rows, lines, 'LIVE', 4)).toEqual(['a', 'b', 'c', 'd', 'LIVE']);
  });

  it('is last with no place or one past the rows, and alone on an empty list', () => {
    expect(withLive(rows, lines, 'LIVE', null)).toEqual(['a', 'b', 'c', 'd', 'LIVE']);
    expect(withLive(rows, lines, 'LIVE', 99)).toEqual(['a', 'b', 'c', 'd', 'LIVE']);
    expect(withLive([], [], 'LIVE', 1)).toEqual(['LIVE']);
    expect(withLive([], [], 'LIVE', null)).toEqual(['LIVE']);
  });
});

describe('where the list is scrolled to', () => {
  it('is where it was for the same clips, and the top for others', () => {
    expect(keptScroll('a,b', 'a,b', 180)).toBe(180);
    expect(keptScroll('a', 'a,b', 180)).toBe(0);
    expect(keptScroll(undefined, 'a', 180)).toBe(0);
  });
});

describe('typing into a row’s field', () => {
  it('writes mods as pairs of letters or digits, and none as nothing', () => {
    expect(parseMods('hddt')).toBe('HDDT');
    expect(parseMods('HD')).toBe('HD');
    expect(parseMods('none')).toBe('');
    expect(parseMods('-')).toBe('');
    expect(parseMods('HDD')).toBeUndefined();
    expect(parseMods('H')).toBeUndefined();
    expect(parseMods('A'.repeat(18))).toBeUndefined();
    expect(parseMods('')).toBeUndefined();
  });

  it('reads a day as the year, the month and the day, and writes it the same way', () => {
    const limits = { min: Date.UTC(2007, 0, 1), max: Date.UTC(2099, 11, 31) };
    expect(parseDay('2024-02-29', limits)).toBe(Date.UTC(2024, 1, 29));
    expect(parseDay('2024-2-9', limits)).toBe(Date.UTC(2024, 1, 9));
    expect(dayText(Date.UTC(2024, 1, 9, 23, 59))).toBe('2024-02-09');
    // A day the calendar does not have, a text that is no day, and days outside the limits.
    expect(parseDay('2023-02-29', limits)).toBeUndefined();
    expect(parseDay('2024-13-01', limits)).toBeUndefined();
    expect(parseDay('29/02/2024', limits)).toBeUndefined();
    expect(parseDay('2006-12-31', limits)).toBeUndefined();
    expect(parseDay('2100-01-01', limits)).toBeUndefined();
  });

  it('takes two times of one day as the same day', () => {
    expect(sameDay(Date.UTC(2024, 1, 9), Date.UTC(2024, 1, 9, 18, 30))).toBe(true);
    expect(sameDay(Date.UTC(2024, 1, 9, 23, 59), Date.UTC(2024, 1, 10))).toBe(false);
  });
});
