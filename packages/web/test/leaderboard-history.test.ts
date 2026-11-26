/**
 * The history of the leaderboard's rows for the packs that move them: the rows (as a pack reads
 * them) at each moment the live row takes a new place, made once the website's answers are in and
 * kept when only the pictures arrive.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore, PlayRecord, WidgetSources } from '@ord/core';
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

function sources(change: Partial<WidgetSources> = {}): WidgetSources {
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
    leaderboard: BOARD,
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreaks: 0,
    ...change,
  };
}

const RECORD = {
  scores: [],
  combos: [],
  accuracy: [],
  initialAccuracy: 1,
  health: [],
  initialHealth: 1,
  client: 'lazer',
} as unknown as PlayRecord;

const names = (state: readonly { name?: unknown }[]) => state.map((item) => item.name);

describe('the leaderboard history', () => {
  it('holds the rows as a pack reads them at each moment the live row has a new place', () => {
    const history = leaderboardHistory(sources(), RECORD)!;
    expect(history.times).toEqual([Number.NEGATIVE_INFINITY, 1000, 2000]);
    expect(history.states.map(names)).toEqual([
      ['Alpha', 'Bravo', 'Player'],
      ['Alpha', 'Player', 'Bravo'],
      ['Player', 'Alpha', 'Bravo'],
    ]);
    expect(history.states[2]![0]).toMatchObject({ rank: 1, live: true, mods: '', 'combo.max': 0 });
  });

  it('is none without a leaderboard', () => {
    expect(leaderboardHistory(sources({ leaderboard: null }), RECORD)).toBeNull();
  });
});

describe('the source of the leaderboard history', () => {
  it('has none until the leaderboard is known, then makes it once', () => {
    let current: WidgetSources | null = null;
    const source = leaderboardHistorySource(() => current, RECORD);
    expect(source()).toBeNull();
    current = sources({ leaderboard: null });
    expect(source()).toBeNull();
    current = sources();
    const first = source();
    expect(first).not.toBeNull();
    expect(source()).toBe(first);
  });

  it('keeps the history when the pictures arrive, and makes it again for another leaderboard', () => {
    let current: WidgetSources = sources();
    const source = leaderboardHistorySource(() => current, RECORD);
    const first = source();
    current = { ...current, avatars: [{ userId: 1, sha256: 'a'.repeat(64) }] };
    expect(source()).toBe(first);
    current = sources({ leaderboard: { scores: [score('Other', 70)], order: 'pp' } });
    expect(source()).not.toBe(first);
    expect(names(source()!.states[0]!)).toEqual(['Other', 'Player']);
  });
});
