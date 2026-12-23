/**
 * What a leaderboard element reads of its rows: the board its clip asked for with the rows the clip
 * changed, ranked by what they show, with the live row placed among them. Two leaderboards of one
 * play read their own rows from the one set of the website's scores.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD_QUERY, exportBoardKey, widgetFrameAt } from '@ord/core';
import type {
  BoardQuery,
  BoardRows,
  HitWindows,
  Item,
  OsuScore,
  OsuBeatmap,
  Value,
  WidgetSources,
} from '@ord/core';
import { BoardPool } from '../src/playback/board-pool.ts';
import { readPackValues } from '../src/render/pack/pack-values.ts';
import type { HudState } from '../src/render/types.ts';

const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };
const FILE = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'me.png' };
const NONE = { asset: null, frame: { x: 0, y: 0, scale: 1 } };

function score(id: number, name: string, pp: number, total: number): OsuScore {
  return {
    scoreId: id,
    legacyScoreId: null,
    user: { userId: id, username: name, countryCode: null, avatarUrl: null },
    beatmapId: 1,
    mods: [],
    statistics: { great: 1, ok: 0, meh: 0, miss: 0 },
    maxCombo: 100,
    accuracy: 0.99,
    rank: 'S',
    pp,
    totalScore: total,
    legacyTotalScore: null,
    endedAt: 0,
    passed: true,
    hasReplay: false,
  } as unknown as OsuScore;
}

const SCORES = [
  score(1, 'Alpha', 100, 900_000),
  score(2, 'Bravo', 130, 800_000),
  score(3, 'Charlie', 60, 700_000),
];

/** A pool of the three scores, and the widgets' sources and frame that ask it. */
function frameOf() {
  const pool = new BoardPool({ beatmapId: 1, status: 'ranked' } as OsuBeatmap, [], 'lazer');
  pool.setPlay({ client: 'lazer', hasPp: true });
  const { filter } = exportBoardKey(DEFAULT_BOARD_QUERY);
  pool.seed([{ filter, order: null, scores: SCORES, incomplete: false, limits: [] }]);
  const sources = {
    client: 'lazer',
    mods: [],
    clockRate: 1,
    firstObjectTime: 0,
    lastObjectEnd: 1000,
    introStart: 0,
    bpm: [],
    difficulty: null,
    performance: {
      points: [{ time: 0, starRating: 1, pp: 80, fcPp: 120 }],
      finalPp: 80,
      fcPp: 120,
      ssPp: 120,
      calculatorVersion: 'test',
    },
    boards: pool.lookup,
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
  } as unknown as WidgetSources;
  const live = {
    score: 850_000,
    accuracy: 0.98,
    combo: 10,
    maxCombo: 10,
    misses: 0,
    health: 1,
    grade: 'A' as const,
  };
  const widgets = widgetFrameAt(sources, live, 500);
  const state = {
    score: 850_000,
    combo: 10,
    maxCombo: 10,
    accuracy: 0.98,
    client: 'lazer',
    health: 1,
    judgements: { count300: 1, count100: 0, count50: 0, countMiss: 0 },
    widgetSources: sources,
    widgets,
  } as unknown as HudState;
  return { state };
}

/** The rows and the live place `query` reads. */
function read(state: HudState, query: BoardQuery): { rows: string[]; place: Value } {
  const into = new Map<string, Value>();
  readPackValues(
    into,
    ['leaderboard.rows', 'leaderboard.liveRank'],
    state,
    WINDOWS,
    500,
    null,
    null,
    false,
    query,
  );
  const rows = (into.get('leaderboard.rows') as Item[]).map(
    (item) => `${String(item.name)}:${String(item.rank)}`,
  );
  return { rows, place: into.get('leaderboard.liveRank')! };
}

const withRows = (rows: BoardRows): BoardQuery => ({ ...DEFAULT_BOARD_QUERY, rows });

describe('the rows a leaderboard element reads', () => {
  it('are the website’s scores with the live row placed, for a clip with no rows', () => {
    const { state } = frameOf();
    expect(read(state, DEFAULT_BOARD_QUERY)).toEqual({
      rows: ['Bravo:1', 'Alpha:2', 'Player:3', 'Charlie:4'],
      place: 3,
    });
  });

  it('leave off, retype and add rows and rank by what they show, the live row among them', () => {
    const { state } = frameOf();
    const rows: BoardRows = {
      edits: { 's:2': { shown: false }, 's:3': { name: 'Anon', pp: 95 } },
      added: [{ id: 'x', name: 'Mine', score: 1, accuracy: 0.9, combo: 1, mods: '', pp: 85 }],
    };
    expect(read(state, withRows(rows))).toEqual({
      rows: ['Alpha:1', 'Anon:2', 'Mine:3', 'Player:4'],
      place: 4,
    });
  });

  it('give two leaderboards of one play their own rows', () => {
    const { state } = frameOf();
    const a = withRows({ edits: { 's:1': { shown: false } }, added: [] });
    const b = withRows({ edits: { 's:2': { shown: false } }, added: [] });
    expect(read(state, a).rows).toEqual(['Bravo:1', 'Player:2', 'Charlie:3']);
    expect(read(state, b).rows).toEqual(['Alpha:1', 'Player:2', 'Charlie:3']);
    // Reading one does not change the other, nor the board of a clip with no rows.
    expect(read(state, DEFAULT_BOARD_QUERY).rows).toHaveLength(4);
  });

  it('give the picture typed for a row, and none for one switched off', () => {
    const { state } = frameOf();
    const into = new Map<string, Value>();
    readPackValues(
      into,
      ['leaderboard.rows'],
      state,
      WINDOWS,
      500,
      null,
      null,
      false,
      withRows({
        edits: {
          's:1': { avatar: { asset: FILE, frame: { x: 0, y: 0, scale: 2 } } },
          's:2': { avatar: NONE },
        },
        added: [],
      }),
    );
    const items = into.get('leaderboard.rows') as Item[];
    const by = (name: string): Item => items.find((item) => item.name === name)!;
    expect(by('Alpha').avatar).toEqual({
      kind: 'image',
      source: 'library',
      id: FILE.sha256,
      frame: { x: 0, y: 0, scale: 2 },
    });
    expect(by('Bravo').avatar).toBeNull();
    // A row nothing was typed for keeps the website's picture of its player (none was loaded).
    expect(by('Charlie').avatar).toBeNull();
  });

  it('give a style the grade and the misses typed for a row, of the website’s or the clip’s own', () => {
    const { state } = frameOf();
    const into = new Map<string, Value>();
    readPackValues(
      into,
      ['leaderboard.rows'],
      state,
      WINDOWS,
      500,
      null,
      null,
      false,
      withRows({
        edits: { 's:1': { grade: 'XH', misses: 42 }, 'a:x': { misses: 7 } },
        added: [
          {
            id: 'x',
            name: 'Mine',
            score: 1,
            accuracy: 0.9,
            combo: 1,
            mods: '',
            pp: 85,
            grade: 'D',
            misses: 1,
          },
        ],
      }),
    );
    const items = into.get('leaderboard.rows') as Item[];
    const by = (name: string): Item => items.find((item) => item.name === name)!;
    // The website's score was an S with no miss.
    expect(by('Bravo')).toMatchObject({ grade: 'S', 'count.miss': 0 });
    expect(by('Alpha')).toMatchObject({ grade: 'SS', 'count.miss': 42 });
    expect(by('Alpha')['grade.colour']).not.toEqual(by('Bravo')['grade.colour']);
    // The added row has the grade it was added with and the misses typed for it since.
    expect(by('Mine')).toMatchObject({ grade: 'D', 'count.miss': 7 });
  });
});
