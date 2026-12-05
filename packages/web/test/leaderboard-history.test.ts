/**
 * The history of the leaderboard's rows for the packs that move them: the rows (as a pack reads
 * them) at each moment the live row takes a new place, made once the website's answers are in and
 * kept when only the pictures arrive.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD_QUERY as Q } from '@ord/core';
import type { BoardQuery, LeaderboardSource, OsuScore, PlayRecord, WidgetSources } from '@ord/core';
import {
  leaderboardHistory,
  leaderboardHistorySource,
} from '../src/render/pack/leaderboard-history.ts';

function score(name: string, pp: number): OsuScore {
  return {
    scoreId: pp,
    legacyScoreId: null,
    user: { userId: pp, username: name, countryCode: 'NZ', avatarUrl: null },
    beatmapId: 1,
    mods: [{ acronym: 'HD' }, { acronym: 'CL' }],
    statistics: {
      great: 1,
      ok: 0,
      meh: 0,
      miss: 0,
      largeTickHit: 0,
      largeTickMiss: 0,
      smallTickHit: 0,
      smallTickMiss: 0,
      sliderTailHit: 0,
    },
    maxCombo: 100,
    accuracy: 0.99,
    rank: 'S',
    pp,
    totalScore: pp * 1000,
    legacyTotalScore: null,
    endedAt: 0,
    passed: true,
    hasReplay: false,
  };
}

const BOARD = { scores: [score('Alpha', 100), score('Bravo', 50)], order: 'pp' as const };

/** What a test changes of the sources; `leaderboard` is the one board every query is answered with. */
type Change = Partial<Omit<WidgetSources, 'boards'>> & { leaderboard?: LeaderboardSource | null };

function sources(change: Change = {}): WidgetSources {
  const { leaderboard = BOARD, ...rest } = change;
  return {
    client: 'lazer',
    mods: [],
    clockRate: 1,
    firstObjectTime: 0,
    lastObjectEnd: 4000,
    introStart: 0,
    bpm: [],
    difficulty: null,
    performance: {
      points: [
        { time: 1000, starRating: 1, pp: 60, fcPp: 120 },
        { time: 2000, starRating: 2, pp: 120, fcPp: 120 },
      ],
      finalPp: 120,
      fcPp: 120,
      ssPp: 120,
      calculatorVersion: 'test',
    },
    boards: () => leaderboard,
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
    ...rest,
  };
}

const RECORD = {
  scores: [],
  combos: [],
  counts: [],
  accuracy: [],
  initialAccuracy: 1,
  health: [],
  initialHealth: 1,
  client: 'lazer',
} as unknown as PlayRecord;

const names = (state: readonly { name?: unknown }[]) => state.map((item) => item.name);

describe('the leaderboard history', () => {
  it('holds the rows as a pack reads them at each moment the live row has a new place', () => {
    const history = leaderboardHistory(sources(), RECORD, Q)!;
    expect(history.times).toEqual([Number.NEGATIVE_INFINITY, 1000, 2000]);
    expect(history.states.map(names)).toEqual([
      ['Alpha', 'Bravo', 'Player'],
      ['Alpha', 'Player', 'Bravo'],
      ['Player', 'Alpha', 'Bravo'],
    ]);
    expect(history.states[2]![0]).toMatchObject({ rank: 1, live: true, mods: '', 'combo.max': 0 });
  });

  it('leaves where a row’s mods are to the frame: its items say nothing of them', () => {
    const history = leaderboardHistory(sources(), RECORD, Q)!;
    for (const state of history.states) {
      for (const item of state) {
        for (const field of ['modStart', 'modEnd', 'hasModIcons']) {
          expect(field in item, `${String(item.name)} ${field}`).toBe(false);
        }
      }
    }
  });

  it('shares the item of a website row between the states where it has the same rank', () => {
    const history = leaderboardHistory(sources(), RECORD, Q)!;
    const [first, second, third] = history.states;
    // Alpha is first in the first two states, Bravo third in the last two.
    expect(second![0]).toBe(first![0]);
    expect(third![2]).toBe(second![2]);
    // The live row is made for each state.
    expect(second![1]).not.toBe(third![0]);
    expect(second![1]).toMatchObject({ rank: 2, live: true });
  });

  it('holds few items for a hundred rows and thousands of changes', () => {
    const scores = Array.from({ length: 100 }, (_, i) => score(`Row ${i}`, 1000 - i));
    // The pp swings between the top and the bottom of the board at every point.
    const points = Array.from({ length: 3000 }, (_, i) => ({
      time: i,
      starRating: 1,
      pp: i % 2 === 0 ? 2000 : 1,
      fcPp: 2000,
    }));
    const swing = sources({
      leaderboard: { scores, order: 'pp' },
      performance: { ...sources().performance!, points },
    });
    const history = leaderboardHistory(swing, RECORD, Q)!;
    expect(history.states.length).toBeGreaterThan(2999);
    const states = history.states.flat();
    const website = new Set(states.filter((item) => item.live !== true));
    // A website row has the live row above or below it: two items at most.
    expect(website.size).toBeLessThanOrEqual(200);
    expect(history.states[0]).toHaveLength(101);
  });

  it('is none without a leaderboard', () => {
    expect(leaderboardHistory(sources({ leaderboard: null }), RECORD, Q)).toBeNull();
  });
});

describe('the source of the leaderboard history', () => {
  it('has none until the leaderboard is known, then makes it once', () => {
    let current: WidgetSources | null = null;
    const source = leaderboardHistorySource(() => current, RECORD);
    expect(source(Q)).toBeNull();
    current = sources({ leaderboard: null });
    expect(source(Q)).toBeNull();
    current = sources();
    const first = source(Q);
    expect(first).not.toBeNull();
    expect(source(Q)).toBe(first);
  });

  it('keeps the history when the pictures arrive, and makes it again for another leaderboard', () => {
    let current: WidgetSources = sources();
    const source = leaderboardHistorySource(() => current, RECORD);
    const first = source(Q);
    current = { ...current, avatars: [{ userId: 1, sha256: 'a'.repeat(64) }] };
    expect(source(Q)).toBe(first);
    current = sources({ leaderboard: { scores: [score('Other', 70)], order: 'pp' } });
    expect(source(Q)).not.toBe(first);
    expect(names(source(Q)!.states[0]!)).toEqual(['Other', 'Player']);
  });

  it('makes one history for each board asked for, from that board’s own scores', () => {
    const small: BoardQuery = { ...Q, size: 50 };
    const only: LeaderboardSource = { scores: [score('Only', 90)], order: 'pp' };
    const boards = (query: Readonly<BoardQuery>): LeaderboardSource =>
      query.size === 50 ? only : BOARD;
    const current: WidgetSources = { ...sources(), boards };
    const source = leaderboardHistorySource(() => current, RECORD);
    expect(names(source(Q)!.states[0]!)).toEqual(['Alpha', 'Bravo', 'Player']);
    expect(names(source(small)!.states[0]!)).toEqual(['Only', 'Player']);
    // Each is kept: asking for one does not make the other again.
    expect(source(Q)).toBe(source(Q));
    expect(source(small)).toBe(source(small));
  });
});

describe('the history of a leaderboard clip with its own player values', () => {
  /** A board with two scores of the player (id 100) and one of another. */
  const mine = (pp: number): OsuScore => ({
    ...score('Website Name', pp),
    user: { userId: 100, username: 'Website Name', countryCode: 'NZ', avatarUrl: null },
  });
  const own = sources({
    leaderboard: { scores: [score('Alpha', 200), mine(90)], order: 'pp' },
    player: { userId: 100 } as WidgetSources['player'],
  });

  it('names the player’s other scores as the clip does, and not as the website does', () => {
    const typed = leaderboardHistory(own, RECORD, Q, { name: 'Typed Name' })!;
    expect(names(typed.states[0]!)).toEqual(['Alpha', 'Typed Name', 'Typed Name']);
    // Without the clip's values the website's name stays.
    expect(names(leaderboardHistory(own, RECORD, Q)!.states[0]!)).toEqual([
      'Alpha',
      'Website Name',
      'Player',
    ]);
  });

  it('is made again for other player values, and kept for the same', () => {
    const source = leaderboardHistorySource(() => own, RECORD);
    const first = source(Q, { name: 'Typed Name' });
    expect(source(Q, { name: 'Typed Name' })).toBe(first);
    expect(source(Q, { name: 'Another' })).not.toBe(first);
    expect(names(source(Q, { name: 'Another' })!.states[0]!)).toContain('Another');
  });

  it('keeps two rows of one name apart (they are told by the row’s id, not by the name)', () => {
    const two = (id: string, pp: number) => ({
      id,
      name: 'Same',
      score: 1,
      accuracy: 0.9,
      combo: 1,
      mods: '',
      pp,
    });
    const board: LeaderboardSource = {
      scores: [],
      order: 'pp',
      rows: { edits: {}, added: [two('x', 150), two('y', 100)] },
    };
    // The play passes the second row, then the first: each row has the rank 2 in some state.
    const points = [
      { time: 1000, starRating: 1, pp: 120, fcPp: 200 },
      { time: 2000, starRating: 1, pp: 200, fcPp: 200 },
    ];
    const moving = sources({
      leaderboard: board,
      performance: { ...sources().performance!, points },
    });
    const history = leaderboardHistory(moving, RECORD, Q)!;
    const others = history.states.map((state) =>
      state.filter((item) => item.live !== true).map((item) => item.pp),
    );
    expect(others).toEqual([
      [150, 100],
      [150, 100],
      [150, 100],
    ]);
  });
});
