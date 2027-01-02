/**
 * What a leaderboard element reads of the library's replays: a board that takes its scores from
 * Local or Both reads them with the values of their files, ranked beside the website's scores
 * with the live row placed among them, a clip's own rows (a typed name or picture) applying to
 * them, and a clip that takes the website's scores alone reading what it always did.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  DEFAULT_BOARD_QUERY,
  boardQueryOf,
  effectiveModsFilter,
  widgetFrameAt,
} from '@ord/core';
import type {
  BoardQuery,
  HitWindows,
  Item,
  LocalRow,
  OsuScore,
  OsuBeatmap,
  Value,
  WidgetSources,
} from '@ord/core';
import { BoardPool } from '../src/playback/board-pool.ts';
import { rowIdOfItem } from '../src/render/pack/leaderboard-items.ts';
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

/** A replay of the library as a row: lazer's, with `pp` and `score`. */
function local(name: string, pp: number | null, total: number): LocalRow {
  return {
    id: `r:${Buffer.from(name).toString('hex').padStart(8, '0')}`,
    name,
    source: 'imported',
    client: 'lazer',
    score: total,
    accuracy: 0.97,
    combo: 99,
    misses: 2,
    mods: ['HD', 'CL'],
    grade: 'A',
    pp,
  };
}

const ZED = local('Zed', 110, 950_000);
const YAN = local('Yan', 20, 100_000);

/**
 * A pool of the three website scores and the library's two replays, and the sources and frame that
 * ask it.
 */
function frameOf(
  options: {
    rows?: readonly LocalRow[];
    player?: { userId: number; name: string };
    avatars?: { userId: number; sha256: string }[];
  } = {},
) {
  const pool = new BoardPool({ beatmapId: 1, status: 'ranked' } as OsuBeatmap, [], 'lazer');
  pool.setPlay({
    client: 'lazer',
    hasPp: true,
    ...(options.player === undefined ? {} : { player: options.player }),
  });
  pool.seed(
    [
      {
        filter: JSON.stringify(effectiveModsFilter(DEFAULT_BOARD_QUERY.mods)),
        order: null,
        scores: SCORES,
        incomplete: false,
        limits: [],
      },
    ],
    { rows: [...(options.rows ?? [ZED, YAN])] },
  );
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
    player: options.player === undefined ? null : { userId: options.player.userId },
    playerName: 'Player',
    avatars: options.avatars ?? [],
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

const LOCAL: BoardQuery = { ...DEFAULT_BOARD_QUERY, scoresFrom: 'local' };
const BOTH: BoardQuery = { ...DEFAULT_BOARD_QUERY, scoresFrom: 'both' };

describe('the rows a leaderboard element reads from the library', () => {
  it('are the website’s scores alone for a clip that takes them from the website', () => {
    const { state } = frameOf();
    expect(read(state, DEFAULT_BOARD_QUERY)).toEqual({
      rows: ['Bravo:1', 'Alpha:2', 'Player:3', 'Charlie:4'],
      place: 3,
    });
  });

  it('are the same for a clip saved before the choice existed as for one on the website', () => {
    const { state } = frameOf();
    const options = { order: 'pp', boardSize: '50' };
    const owner = (stored: Record<string, unknown>) => ({
      type: 'leaderboard' as const,
      styleId: 'builtin:leaderboard.arc',
      options: stored,
      shape: 'horizontal' as const,
    });
    const old = boardQueryOf(BUILTIN_STYLES, owner(options));
    const chosen = boardQueryOf(BUILTIN_STYLES, owner({ ...options, scoresFrom: 'osuWebsite' }));
    expect(read(state, old)).toEqual(read(state, chosen));
    expect(read(state, old).rows).toEqual(['Bravo:1', 'Alpha:2', 'Player:3', 'Charlie:4']);
  });

  it('are the library’s replays alone for Local, with the live row placed among them', () => {
    const { state } = frameOf();
    // Zed 110 pp, the live row 80 pp, Yan 20 pp.
    expect(read(state, LOCAL)).toEqual({ rows: ['Zed:1', 'Player:2', 'Yan:3'], place: 2 });
  });

  it('are both, ranked together, for Both', () => {
    const { state } = frameOf();
    expect(read(state, BOTH)).toEqual({
      rows: ['Bravo:1', 'Zed:2', 'Alpha:3', 'Player:4', 'Charlie:5', 'Yan:6'],
      place: 4,
    });
  });

  it('give a replay the values of its file, its row’s id and no picture', () => {
    const { state } = frameOf();
    const into = new Map<string, Value>();
    readPackValues(into, ['leaderboard.rows'], state, WINDOWS, 500, null, null, false, LOCAL);
    const items = into.get('leaderboard.rows') as Item[];
    const zed = items.find((item) => item.name === 'Zed')!;
    expect(zed).toMatchObject({
      pp: 110,
      'score.total': 950_000,
      'combo.max': 99,
      'count.miss': 2,
      // Classic only marks a stable replay: it is no mod of the play.
      mods: 'HD',
      grade: 'A',
      avatar: null,
      live: false,
    });
    expect(rowIdOfItem(zed)).toBe(ZED.id);
    expect(rowIdOfItem(items.find((item) => item.live === true))).toBeUndefined();
  });

  it('take what the clip typed for a replay: its name and its picture, and a value that moves it', () => {
    const { state } = frameOf();
    const typed: BoardQuery = {
      ...LOCAL,
      rows: {
        edits: {
          [YAN.id]: { name: 'Typed Yan', pp: 500, avatar: { asset: FILE, frame: NONE.frame } },
          [ZED.id]: { shown: false },
        },
        added: [],
      },
    };
    expect(read(state, typed).rows).toEqual(['Typed Yan:1', 'Player:2']);
    const into = new Map<string, Value>();
    readPackValues(into, ['leaderboard.rows'], state, WINDOWS, 500, null, null, false, typed);
    const yan = (into.get('leaderboard.rows') as Item[]).find((item) => item.name === 'Typed Yan')!;
    expect(yan.avatar).toMatchObject({ kind: 'image', source: 'library', id: FILE.sha256 });
    // The same replay on another clip is as its file says.
    expect(read(state, LOCAL).rows).toEqual(['Zed:1', 'Player:2', 'Yan:3']);
  });

  it('keep the names of the longest kind whole: a replay’s name is never cut', () => {
    const long = local('W'.repeat(40), 200, 1);
    const pool = new BoardPool({ beatmapId: 1, status: 'ranked' } as OsuBeatmap, [], 'lazer');
    pool.setPlay({ client: 'lazer', hasPp: true });
    pool.seed([], { rows: [long] });
    const { state } = frameOf();
    const sources = { ...state.widgetSources!, boards: pool.lookup };
    const here = {
      ...state,
      widgetSources: sources,
      widgets: widgetFrameAt(
        sources,
        { score: 1, accuracy: 1, combo: 1, maxCombo: 1, misses: 0, health: 1, grade: 'S' },
        500,
      ),
    } as HudState;
    expect(read(here, LOCAL).rows[0]).toBe(`${'W'.repeat(40)}:1`);
  });
});

describe('the picture of a library replay’s row', () => {
  const MINE = { sha256: 'a'.repeat(64) };
  const BRAVO = { sha256: 'b'.repeat(64) };
  const PLAYER = { userId: 99, name: 'Player' };
  const known = (rows: LocalRow[]) =>
    frameOf({
      rows,
      player: PLAYER,
      avatars: [
        { userId: 99, sha256: MINE.sha256 },
        { userId: 2, sha256: BRAVO.sha256 },
      ],
    });
  const itemsOf = (state: HudState, query: BoardQuery = LOCAL): Item[] => {
    const into = new Map<string, Value>();
    readPackValues(into, ['leaderboard.rows'], state, WINDOWS, 500, null, null, false, query);
    return into.get('leaderboard.rows') as Item[];
  };
  const pictureOf = (items: Item[], name: string): Value | undefined =>
    items.find((item) => item.name === name)?.avatar;

  it('is the picture of the replay’s own player when the name is theirs, whatever the case', () => {
    const { state } = known([local('PLAYER', 50, 100), local('player', 40, 90)]);
    const items = itemsOf(state);
    for (const name of ['PLAYER', 'player']) {
      expect(pictureOf(items, name)).toEqual({ kind: 'image', source: 'avatar', id: MINE.sha256 });
    }
  });

  it('is the picture of the play’s player when the file has a name they no longer use', () => {
    // The replay shown and the row are by "Player"; the website's profile has another name now.
    const { state } = frameOf({
      rows: [local('Player', 50, 100), local('Renamed', 40, 90)],
      player: { userId: 99, name: 'Renamed later' },
      avatars: [{ userId: 99, sha256: MINE.sha256 }],
    });
    const items = itemsOf(state).filter((item) => item.live === false);
    expect(pictureOf(items, 'Player')).toEqual({
      kind: 'image',
      source: 'avatar',
      id: MINE.sha256,
    });
    expect(pictureOf(items, 'Renamed')).toBeNull();
  });

  it('is the picture of a website player whose score is loaded when the name is theirs, in any case', () => {
    const { state } = known([local('bRAVO', 50, 100)]);
    expect(pictureOf(itemsOf(state), 'bRAVO')).toEqual({
      kind: 'image',
      source: 'avatar',
      id: BRAVO.sha256,
    });
    // The name stays the replay's, as the row shows it.
    expect(itemsOf(state).some((item) => item.name === 'bRAVO')).toBe(true);
  });

  it('is none for a name no player of the play has: the initials', () => {
    const { state } = known([local('Nobody', 50, 100)]);
    expect(pictureOf(itemsOf(state), 'Nobody')).toBeNull();
  });

  it('is none for a player whose picture was not downloaded, and for the play’s player without a profile', () => {
    const { state } = frameOf({ rows: [local('Bravo', 50, 100)], avatars: [] });
    expect(pictureOf(itemsOf(state), 'Bravo')).toBeNull();
    const own = frameOf({ rows: [local('Player', 50, 100)], avatars: [] });
    expect(pictureOf(itemsOf(own.state), 'Player')).toBeNull();
  });

  it('is the picture the clip typed for the row, when it typed one', () => {
    const row = local('Bravo', 50, 100);
    const { state } = known([row]);
    const typed: BoardQuery = {
      ...LOCAL,
      rows: { edits: { [row.id]: { avatar: { asset: FILE, frame: NONE.frame } } }, added: [] },
    };
    expect(pictureOf(itemsOf(state, typed), 'Bravo')).toMatchObject({
      kind: 'image',
      source: 'library',
      id: FILE.sha256,
    });
    // Another clip's row of the same replay is not touched.
    expect(pictureOf(itemsOf(state), 'Bravo')).toEqual({
      kind: 'image',
      source: 'avatar',
      id: BRAVO.sha256,
    });
  });

  it('is one a row picked as None keeps off', () => {
    const row = local('Bravo', 50, 100);
    const { state } = known([row]);
    const typed: BoardQuery = {
      ...LOCAL,
      rows: { edits: { [row.id]: { avatar: { asset: null, frame: NONE.frame } } }, added: [] },
    };
    expect(pictureOf(itemsOf(state, typed), 'Bravo')).toBeNull();
  });
});
