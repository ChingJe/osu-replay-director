/**
 * The rows a leaderboard clip added where the website has no board (`BoardPool`): the clip draws
 * them and the play, ranked among themselves, and nothing else that asks for a board has one. The
 * video draws what the preview does. Every name and number is made up.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BOARD_QUERY,
  boardRows,
  exportBoardKey,
  modsFilterFromOptions,
  playEndPlace,
  widgetFrameAt,
} from '@ord/core';
import type {
  AddedRow,
  BoardQuery,
  BoardRows,
  ExportBoard,
  OsuBeatmap,
  WidgetSources,
} from '@ord/core';
import { replyOn } from '../../../test-support/website-answer.ts';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import type { Ask } from '../src/playback/online-play.ts';
import { websiteOf } from './website-of.ts';

const RANKED = { beatmapId: 42, status: 'ranked' } as OsuBeatmap;
const UNRANKED = { beatmapId: 42, status: 'graveyard' } as OsuBeatmap;
const PLAY_PP = 80;

const added = (id: string, name: string, pp: number): AddedRow => ({
  id,
  name,
  score: pp * 1000,
  accuracy: 0.97,
  combo: 99,
  mods: '',
  pp,
});
const TWO_ROWS: BoardRows = {
  edits: {},
  added: [added('one', 'Player one', 60), added('two', 'Player two', 120)],
};
const PLAIN: BoardQuery = { ...DEFAULT_BOARD_QUERY };
const LEADERBOARD: BoardQuery = { ...PLAIN, leaderboard: true };
const WITH_ROWS: BoardQuery = { ...LEADERBOARD, rows: TWO_ROWS };
const unticked = (...ids: string[]): BoardQuery => ({
  ...LEADERBOARD,
  rows: { ...TWO_ROWS, edits: Object.fromEntries(ids.map((id) => [`a:${id}`, { shown: false }])) },
});
const FILTER = modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'HR,EZ' });

/** An `Ask` whose leaderboard requests wait for `answer`: scores by the mods asked for, null for a failure. */
function website() {
  const held = new Map<string, (scores: readonly unknown[] | null) => void>();
  const ask = ((channel: string, request: { mods: string[] }) =>
    channel === 'osuApi.leaderboard'
      ? new Promise((resolve) => {
          held.set(request.mods.join(''), (scores) =>
            resolve(scores === null ? null : replyOn(channel, { scores })),
          );
        })
      : Promise.resolve(null)) as unknown as Ask;
  const answer = async (mods: string, scores: readonly unknown[] | null): Promise<void> => {
    await vi.waitFor(() => expect([...held.keys()]).toContain(mods));
    held.get(mods)!(scores);
    held.delete(mods);
  };
  return { ask, answer };
}

function poolOf(beatmap: OsuBeatmap | null, ask: Ask | null = null, now?: () => number): BoardPool {
  const pool = new BoardPool(beatmap, [], 'lazer', ask && websiteOf(ask, now));
  pool.setPlay({ client: 'lazer', hasPp: true });
  return pool;
}

/** A pool whose one request of the website failed. */
async function failedPool(): Promise<BoardPool> {
  const { ask, answer } = website();
  const pool = poolOf(RANKED, ask);
  const loading = pool.ensure([PLAIN]);
  await answer('', null);
  await loading;
  return pool;
}

function sourcesOf(pool: BoardPool): WidgetSources {
  return {
    client: 'lazer',
    mods: [],
    clockRate: 1,
    firstObjectTime: 0,
    lastObjectEnd: 1000,
    introStart: 0,
    bpm: [],
    difficulty: null,
    performance: {
      points: [{ time: 0, starRating: 1, pp: PLAY_PP, fcPp: 100 }],
      finalPp: PLAY_PP,
      fcPp: 100,
      ssPp: 120,
      calculatorVersion: 'test',
    },
    boards: pool.lookup,
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
  };
}

/** The rows drawn of `query` as `place name`, best first; null when nothing is drawn. */
function drawn(pool: BoardPool, query: BoardQuery): string[] | null {
  const live = {
    score: 80_000,
    accuracy: 1,
    combo: 1,
    maxCombo: 1,
    misses: 0,
    health: 1,
    grade: 'A' as const,
  };
  const board = widgetFrameAt(sourcesOf(pool), live, 500).board(query);
  return board?.rows.map((row) => `${row.rank} ${row.username}`) ?? null;
}

const RANKING = ['1 Player two', '2 Player', '3 Player one'];

afterEach(() => vi.restoreAllMocks());

describe('the rows a clip added, where the website has no board', () => {
  it.each([
    ['there is no data of the website', () => poolOf(null)],
    ['the beatmap has no leaderboard', () => poolOf(UNRANKED)],
    ['the website cannot be reached', failedPool],
  ])('are drawn with the play among them when %s', async (_, make) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pool = await make();
    expect(drawn(pool, WITH_ROWS)).toEqual(RANKING);
    // Without them the clip draws the play alone; a card, a text and the thumbnail nothing.
    expect(drawn(pool, LEADERBOARD)).toEqual(['null Player']);
    expect(drawn(pool, PLAIN)).toBeNull();
    const record = { scores: [] } as unknown as Parameters<typeof playEndPlace>[1];
    expect(playEndPlace(sourcesOf(pool), record, PLAIN)).toBeNull();
    expect(playEndPlace(sourcesOf(pool), record, WITH_ROWS)).toBe(2);
  });

  it('are ranked as those of a leaderboard of Local replays with none in the library', () => {
    const pool = poolOf(null);
    for (const order of ['pp', 'score'] as const) {
      const query = { ...WITH_ROWS, order };
      expect(drawn(pool, query)).toEqual(drawn(pool, { ...query, scoresFrom: 'local' }));
    }
  });

  it('are drawn only while ticked, and stay listed to be ticked again', () => {
    const pool = poolOf(null);
    expect(drawn(pool, unticked('two'))).toEqual(['1 Player', '2 Player one']);
    const none = unticked('one', 'two');
    expect(drawn(pool, none)).toEqual(['null Player']);
    const listed = boardRows(pool.boardFor(none)!, { client: 'lazer' });
    expect(listed.map((entry) => [entry.id, entry.shown])).toEqual([
      ['a:two', false],
      ['a:one', false],
    ]);
    expect(pool.boardFor(PLAIN)).toBeNull();
  });

  it.each(['local', 'both'] as const)(
    'leave a board of %s as it is when all are unticked: the replays and the play',
    (scoresFrom) => {
      const query: BoardQuery = { ...unticked('one', 'two'), scoresFrom };
      expect(drawn(poolOf(null), query)).toEqual(['1 Player']);
      const pool = poolOf(null);
      pool.seed([], {
        rows: [
          {
            id: `r:${'a'.repeat(32)}`,
            name: 'Player four',
            source: 'imported',
            client: 'lazer',
            score: 90_000,
            accuracy: 1,
            combo: 1,
            misses: 0,
            mods: [],
            grade: 'A',
            pp: 90,
          },
        ],
      });
      expect(drawn(pool, query)).toEqual(['1 Player four', '2 Player']);
    },
  );

  it('leave the play drawn where the website has a board, with every row unticked', () => {
    const pool = poolOf(RANKED);
    const score = sampleScore(100, { userId: 7, username: 'Player three', beatmapId: 42 });
    const { filter } = exportBoardKey(DEFAULT_BOARD_QUERY);
    pool.seed([{ filter, order: null, scores: [score], incomplete: false, limits: [] }]);
    const none = unticked('one', 'two');
    const edits = { ...none.rows!.edits, [`s:${score.scoreId}`]: { shown: false } };
    expect(drawn(pool, { ...none, rows: { ...TWO_ROWS, edits } })).toEqual(['1 Player']);
  });

  it('leave the play alone in a clip that only changed rows of the website', () => {
    const pool = poolOf(null);
    const edited: BoardQuery = {
      ...LEADERBOARD,
      rows: { edits: { 's:1': { name: 'Player one' } }, added: [] },
    };
    expect(drawn(pool, edited)).toEqual(['null Player']);
    expect(boardRows(pool.boardFor(edited)!, { client: 'lazer' })).toEqual([]);
  });

  it('wait for the website while its answer is on its way, and stand among its scores then', async () => {
    const { ask, answer } = website();
    const pool = poolOf(RANKED, ask);
    // Not asked yet, as for a filter just chosen.
    expect(drawn(pool, WITH_ROWS)).toBeNull();
    const loading = pool.ensure([WITH_ROWS]);
    expect(drawn(pool, WITH_ROWS)).toBeNull();
    await answer('', [sampleScore(100, { userId: 7, username: 'Player three', beatmapId: 42 })]);
    await loading;
    expect(drawn(pool, WITH_ROWS)).toEqual([
      '1 Player two',
      '2 Player three',
      '3 Player',
      '4 Player one',
    ]);
  });

  it('wait for every request of a mods filter before the website counts as having none', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ask, answer } = website();
    const pool = poolOf(RANKED, ask);
    const query: BoardQuery = { ...WITH_ROWS, mods: { ...FILTER, hd: false } };
    const loading = pool.ensure([query]);
    await answer('HR', null);
    await vi.waitFor(() => expect(pool.version).toBeGreaterThan(1));
    expect(drawn(pool, query)).toBeNull();
    await answer('EZ', null);
    await loading;
    expect(drawn(pool, query)).toEqual(RANKING);
  });

  it('stay while the website is asked again, until it answers', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ask, answer } = website();
    let time = 0;
    const pool = poolOf(RANKED, ask, () => time);
    const first = pool.ensure([PLAIN]);
    await answer('', null);
    await first;
    time = 30_000;
    const again = pool.ensure([PLAIN]);
    // Another change of the pool makes the boards again.
    pool.setPlay({ client: 'lazer', hasPp: true });
    expect(drawn(pool, WITH_ROWS)).toEqual(RANKING);
    await answer('', []);
    await again;
    expect(drawn(pool, PLAIN)).toEqual(['1 Player']);
  });

  it('are in the video as in the preview: only the clip that has them, also after a failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const [beatmap, preview] of [
      [null, poolOf(null)],
      [UNRANKED, poolOf(UNRANKED)],
      [RANKED, await failedPool()],
    ] as const) {
      const boards = JSON.parse(JSON.stringify(preview.exported([PLAIN]))) as ExportBoard[];
      const video = poolOf(beatmap);
      video.seed(boards);
      for (const query of [WITH_ROWS, PLAIN, unticked('one', 'two')]) {
        expect(drawn(video, query)).toEqual(drawn(preview, query));
      }
      expect(drawn(video, WITH_ROWS)).toEqual(RANKING);
    }
  });
});
