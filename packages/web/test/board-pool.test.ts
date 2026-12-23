/**
 * How the boards of a play are loaded (`BoardPool`): one request for the global one, else every
 * request the filter names (what the API client kept first, then the others in turn), the answers
 * merged, a failed request leaving a warning and the others' scores, and nothing asked when the
 * filter names no combination. A request is made once however many clips need it: boards that
 * differ in their order or size share the answer, and a board with another filter asks only for
 * what the others did not.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BOARD_QUERY,
  DEFAULT_MODS_FILTER,
  LEADERBOARD_SIZE,
  leaderboardRequests,
  modsFilterFromOptions,
} from '@ord/core';
import type { BoardQuery, IpcChannel, IpcResult, OrdBridge, OsuScore } from '@ord/core';
import { replyOn, websiteAnswer } from '../../../test-support/website-answer.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import { askOnlineParts } from '../src/playback/online-play.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';

const MD5 = '0123456789abcdef0123456789abcdef';
const BEATMAP = { beatmapId: 42, status: 'ranked' };

/** A made-up score of `user`, whose total is `total` and pp `pp`. */
function score(user: number, total: number, pp = total / 1000): OsuScore {
  return {
    scoreId: user * 1000 + total,
    legacyScoreId: null,
    user: { userId: user, username: `Player ${user}`, countryCode: null, avatarUrl: null },
    beatmapId: 42,
    mods: [],
    statistics: { great: 1, ok: 0, meh: 0, miss: 0 },
    maxCombo: 1,
    accuracy: 1,
    rank: 'S',
    pp,
    totalScore: total,
    legacyTotalScore: null,
    endedAt: 0,
    passed: true,
    hasReplay: false,
  } as unknown as OsuScore;
}

const CONNECTED = { ok: true, value: { state: 'connected' } } as IpcResult<never>;

interface Call {
  channel: IpcChannel;
  mods: string[];
}

/**
 * A bridge answering the website's channels: `boards` by the mods asked for (written as one text,
 * `DTHD`; the scores of the one request), `failing` the texts whose request fails. It logs the
 * calls.
 */
function bridgeOf(boards: Record<string, OsuScore[]>, failing: string[] = []) {
  const calls: Call[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async (channel, request) => {
      const asked = request as { mods?: string[]; md5?: string };
      if (channel === 'osuApi.status') return CONNECTED;
      if (channel === 'osuApi.beatmap')
        return { ok: true, value: replyOn(channel, BEATMAP) } as IpcResult<never>;
      calls.push({ channel, mods: asked.mods ?? [] });
      const text = (asked.mods ?? []).join('');
      const scores = boards[text] ?? [];
      if (channel === 'osuApi.leaderboard') {
        if (failing.includes(text)) {
          return {
            ok: false,
            error: { code: 'API_RATE_LIMITED', message: 'x' },
          } as IpcResult<never>;
        }
        return {
          ok: true,
          value: replyOn(channel, { beatmapId: 42, mods: asked.mods, scores }),
        } as IpcResult<never>;
      }
      return { ok: false, error: { code: 'INTERNAL', message: 'x' } } as IpcResult<never>;
    },
  };
  return { bridge, calls };
}

/** What loading the boards `queries` made: the first board's scores, whether it is incomplete, its limits. */
async function load(
  bridge: Pick<OrdBridge, 'invoke'>,
  query: BoardQuery = DEFAULT_BOARD_QUERY,
  replayMods: string[] = [],
  more: BoardQuery[] = [],
) {
  const website = new PlayWebsite(bridge);
  const parts = await askOnlineParts(website, { md5: MD5, playerName: 'Auto' });
  const pool = new BoardPool(parts.beatmap, replayMods, 'lazer', website);
  pool.setPlay({ client: 'lazer', hasPp: true });
  await pool.ensure([query, ...more]);
  const merged = pool.merged(query);
  return {
    pool,
    leaderboard: merged?.scores ?? null,
    leaderboardIncomplete: merged?.incomplete ?? false,
    leaderboardLimits: merged?.limits ?? [],
  };
}

const custom = (combos: string, order: 'pp' | 'score' = 'score'): BoardQuery => ({
  order,
  size: 100,
  mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: combos }),
});

const boardCalls = (calls: Call[], channel: IpcChannel) =>
  calls.filter((call) => call.channel === channel).map((call) => call.mods.join(''));

afterEach(() => vi.restoreAllMocks());

describe('the global leaderboard', () => {
  it('is one request without a filter, as always', async () => {
    const { bridge, calls } = bridgeOf({ '': [score(1, 500), score(2, 900)] });
    const parts = await load(bridge);
    // The website's order is kept: nothing is merged.
    expect(parts.leaderboard?.map((entry) => entry.user.userId)).toEqual([1, 2]);
    expect(calls).toEqual([{ channel: 'osuApi.leaderboard', mods: [] }]);
  });

  it('has none for a beatmap the website does not rank', async () => {
    const { bridge, calls } = bridgeOf({});
    const unranked = {
      invoke: (channel: IpcChannel, request: unknown) =>
        channel === 'osuApi.beatmap'
          ? Promise.resolve({
              ok: true,
              value: replyOn(channel, { beatmapId: 42, status: 'graveyard' }),
            })
          : bridge.invoke(channel as never, request as never),
    } as Pick<OrdBridge, 'invoke'>;
    expect((await load(unranked, custom('DT'))).leaderboard).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('a leaderboard with a mods filter', () => {
  it('asks for each of its requests once, without the mods that make no other board', async () => {
    const requests = leaderboardRequests(custom('DT').mods, []).map((mods) => mods.join(''));
    // DT and NC, each without and with HD.
    expect(requests).toHaveLength(4);
    const { bridge, calls } = bridgeOf({});
    await load(bridge, custom('DT'));
    expect(boardCalls(calls, 'osuApi.leaderboard')).toEqual(requests);
    expect(
      calls.every(
        (call) =>
          call.mods.length > 0 && !call.mods.some((mod) => ['CL', 'SD', 'PF'].includes(mod)),
      ),
    ).toBe(true);
  });

  it('asks for the limit every leaderboard of the application shares', async () => {
    const seen: unknown[] = [];
    const bridge: Pick<OrdBridge, 'invoke'> = {
      invoke: async (channel, request) => {
        if (channel === 'osuApi.status') return CONNECTED;
        if (channel === 'osuApi.beatmap')
          return { ok: true, value: replyOn(channel, BEATMAP) } as IpcResult<never>;
        seen.push((request as { limit: number }).limit);
        return { ok: true, value: replyOn(channel, { scores: [] }) } as IpcResult<never>;
      },
    };
    await load(bridge, custom('HR'));
    expect(new Set(seen)).toEqual(new Set([LEADERBOARD_SIZE]));
  });

  it('merges the answers: a player once, by their better score, in the order', async () => {
    const { bridge } = bridgeOf({
      DT: [score(1, 900), score(2, 700)],
      NC: [score(3, 800), score(1, 950)],
      DTHD: [score(2, 850)],
    });
    const parts = await load(bridge, custom('DT'));
    expect(parts.leaderboard?.map((entry) => [entry.user.userId, entry.totalScore])).toEqual([
      [1, 950],
      [2, 850],
      [3, 800],
    ]);
    const byPp = await load(bridge, custom('DT', 'pp'));
    expect(byPp.leaderboard?.map((entry) => entry.user.userId)).toEqual([1, 2, 3]);
  });

  it('asks as the replay for "same as replay"', async () => {
    const { bridge, calls } = bridgeOf({});
    const mods: BoardQuery['mods'] = {
      ...DEFAULT_MODS_FILTER,
      mode: 'replay',
      hd: false,
      sd: false,
      pf: false,
    };
    await load(bridge, { order: 'score', size: 100, mods }, ['HD', 'NC', 'CL']);
    expect(boardCalls(calls, 'osuApi.leaderboard')).toEqual(['DT', 'NC']);
  });

  it('asks nothing for a custom filter without a combination and lists no one', async () => {
    const { bridge, calls } = bridgeOf({});
    const parts = await load(bridge, custom(''));
    expect(parts.leaderboard).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('keeps what came back when some requests fail, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { bridge } = bridgeOf({ DT: [score(1, 900)], NC: [score(2, 800)] }, ['NC', 'DTHD']);
    const parts = await load(bridge, custom('DT'));
    expect(parts.leaderboard?.map((entry) => entry.user.userId)).toEqual([1]);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain('The leaderboard is incomplete');
    // The user is told too: the parts say it, for the studio and for the export job.
    expect(parts.leaderboardIncomplete).toBe(true);
  });

  it('is complete when every request answered', async () => {
    const { bridge } = bridgeOf({ DT: [score(1, 900)] });
    expect((await load(bridge, custom('DT'))).leaderboardIncomplete).toBe(false);
    expect((await load(bridge)).leaderboardIncomplete).toBe(false);
  });

  it.each([
    [
      'an expired answer',
      () => ({ ok: true, value: websiteAnswer({ scores: [] }, 1, 'API_ERROR') }),
    ],
    ['none', () => ({ ok: false, error: { code: 'NOT_FOUND', message: 'x' } })],
  ])('is complete when the website’s answer to one of the requests is %s', async (_, reply) => {
    const { bridge } = bridgeOf({ DT: [score(1, 900)] });
    const invoke = ((channel: IpcChannel, request: { mods?: string[] }) =>
      request.mods?.includes('NC') === true
        ? Promise.resolve(reply())
        : bridge.invoke(channel, request as never)) as OrdBridge['invoke'];
    const parts = await load({ invoke }, custom('DT'));
    expect(parts.leaderboard?.map((entry) => entry.user.userId)).toEqual([1]);
    expect(parts.leaderboardIncomplete).toBe(false);
  });

  it('has no leaderboard when every request fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = leaderboardRequests(custom('DT').mods, []).map((mods) => mods.join(''));
    const { bridge } = bridgeOf({}, failing);
    const parts = await load(bridge, custom('DT'));
    expect(parts.leaderboard).toBeNull();
    expect(parts.leaderboardIncomplete).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('SD and PF in a leaderboard with a mods filter', () => {
  /** A score of `user` with `mods`, as the website lists it under the plain mods. */
  const withMods = (user: number, total: number, mods: string[]): OsuScore => ({
    ...score(user, total),
    mods: mods.map((acronym) => ({ acronym })),
  });
  /** What the website answers to a request for `DT` (it ignores SD and PF) and for `DTHD`. */
  const answers = {
    DT: [withMods(1, 900, ['DT', 'SD']), withMods(2, 800, ['DT', 'PF']), withMods(3, 700, ['DT'])],
    DTHD: [withMods(1, 600, ['DT', 'HD'])],
  };
  const switches = (sd: boolean, pf: boolean): BoardQuery => ({
    order: 'score',
    size: 100,
    mods: { ...custom('DT').mods, sd, pf },
  });

  it('never asks for them, and keeps their scores while the switches are on', async () => {
    const { bridge, calls } = bridgeOf(answers);
    const parts = await load(bridge, switches(true, true));
    expect(parts.leaderboard?.map((entry) => entry.user.userId)).toEqual([1, 2, 3]);
    const asked = boardCalls(calls, 'osuApi.leaderboard');
    expect(asked).toEqual(['DT', 'DTHD', 'NC', 'NCHD']);
  });

  it('drops the scores with SD when SD is off, a player falling back to another score', async () => {
    const { bridge } = bridgeOf(answers);
    const parts = await load(bridge, switches(false, true));
    expect(parts.leaderboard?.map((entry) => [entry.user.userId, entry.totalScore])).toEqual([
      [2, 800],
      [3, 700],
      [1, 600],
    ]);
  });

  it('drops the scores with PF when PF is off, and with both off the rest stay', async () => {
    const { bridge } = bridgeOf(answers);
    const noPf = await load(bridge, switches(true, false));
    expect(noPf.leaderboard?.map((entry) => entry.user.userId)).toEqual([1, 3]);
    const neither = await load(bridge, switches(false, false));
    expect(neither.leaderboard?.map((entry) => entry.user.userId)).toEqual([3, 1]);
  });

  it('asks the same requests whatever the switches say', async () => {
    const asked: string[][] = [];
    for (const [sd, pf] of [
      [true, true],
      [false, true],
      [false, false],
    ] as const) {
      const { bridge, calls } = bridgeOf({});
      await load(bridge, switches(sd, pf));
      asked.push(boardCalls(calls, 'osuApi.leaderboard').slice());
    }
    expect(new Set(asked.map((list) => list.join(','))).size).toBe(1);
  });
});

describe('the scores below which more may exist', () => {
  const fullBoard = (from: number, top: number): OsuScore[] =>
    Array.from({ length: LEADERBOARD_SIZE }, (_, index) => score(from + index, top - index));

  it('names the last score of a global leaderboard that came back full, none for a short one', async () => {
    const full = fullBoard(1, 9000);
    const parts = await load(bridgeOf({ '': full }).bridge);
    expect(parts.leaderboardLimits.map((entry) => entry.user.userId)).toEqual([
      full[LEADERBOARD_SIZE - 1]!.user.userId,
    ]);
    const short = await load(bridgeOf({ '': full.slice(0, 10) }).bridge);
    expect(short.leaderboardLimits).toEqual([]);
  });

  it('names the last of each full request of a filter, and not that of a short one', async () => {
    const dt = fullBoard(1, 9000);
    const hd = fullBoard(1000, 8000);
    const parts = await load(
      bridgeOf({ DT: dt, NC: hd, DTHD: [score(5000, 100)] }).bridge,
      custom('DT'),
    );
    const users = parts.leaderboardLimits.map((entry) => entry.user.userId);
    expect(users).toContain(dt[LEADERBOARD_SIZE - 1]!.user.userId);
    expect(users).toContain(hd[LEADERBOARD_SIZE - 1]!.user.userId);
    expect(users).not.toContain(5000);
  });

  it('has none for a filter whose requests all came back short', async () => {
    const parts = await load(
      bridgeOf({ DT: [score(1, 900)], NC: [score(2, 800)] }).bridge,
      custom('DT'),
    );
    expect(parts.leaderboardLimits).toEqual([]);
  });
});

describe('a request is made once however many boards need it', () => {
  it('shares the answer of boards that differ in order and size: they add no request', async () => {
    const { bridge, calls } = bridgeOf({ '': [score(1, 500), score(2, 900), score(3, 700)] });
    const byScore: BoardQuery = { ...DEFAULT_BOARD_QUERY, order: 'score', size: 50 };
    const { pool } = await load(bridge, DEFAULT_BOARD_QUERY, [], [byScore]);
    // One global request for both boards.
    expect(boardCalls(calls, 'osuApi.leaderboard')).toEqual(['']);
    // Each board is ranked as its query says, from the one answer.
    const pp = pool.boardFor(DEFAULT_BOARD_QUERY)!;
    const total = pool.boardFor(byScore)!;
    expect(pp).toMatchObject({ order: 'pp', size: 100 });
    expect(total).toMatchObject({ order: 'score', size: 50 });
    expect(pp.scores).toEqual(total.scores);
  });

  it('gives the same object for the same settings while the answers are the same', async () => {
    const { bridge } = bridgeOf({ '': [score(1, 500)] });
    const { pool } = await load(bridge);
    // A second query of the same filter, order and size is the same board.
    expect(pool.boardFor({ ...DEFAULT_BOARD_QUERY })).toBe(pool.boardFor(DEFAULT_BOARD_QUERY));
  });

  it('asks only for what the boards loaded so far did not ask: a new filter adds its own requests', async () => {
    const { bridge, calls } = bridgeOf({ '': [score(1, 500)] });
    const { pool } = await load(bridge);
    expect(boardCalls(calls, 'osuApi.leaderboard')).toEqual(['']);
    const filtered = custom('DT');
    await pool.ensure([DEFAULT_BOARD_QUERY, filtered]);
    const asked = boardCalls(calls, 'osuApi.leaderboard');
    // The global request is not made again; the filter's four are.
    expect(asked.filter((mods) => mods === '')).toHaveLength(1);
    expect(asked).toHaveLength(1 + leaderboardRequests(filtered.mods, []).length);
    // The same filter in the other order makes none.
    const before = calls.length;
    await pool.ensure([{ ...filtered, order: 'pp' }]);
    expect(calls.length).toBe(before);
  });

  it('does not ask again for a request that is on its way: two asks at once make one', async () => {
    const { bridge, calls } = bridgeOf({ '': [score(1, 500)] });
    const { pool } = await load(bridge, { ...DEFAULT_BOARD_QUERY });
    const fresh = new BoardPool(
      { beatmapId: 42, status: 'ranked' } as never,
      [],
      'lazer',
      new PlayWebsite(bridge),
    );
    const before = calls.length;
    await Promise.all([fresh.ensure([DEFAULT_BOARD_QUERY]), fresh.ensure([DEFAULT_BOARD_QUERY])]);
    expect(boardCalls(calls.slice(before), 'osuApi.leaderboard')).toEqual(['']);
    expect(pool.isAsked(DEFAULT_BOARD_QUERY)).toBe(true);
    expect(fresh.isLoaded([DEFAULT_BOARD_QUERY])).toBe(true);
  });

  it('counts the requests a board takes, and none for a board without a leaderboard', async () => {
    const { bridge } = bridgeOf({});
    const { pool } = await load(bridge);
    expect(pool.requestCount(DEFAULT_BOARD_QUERY)).toBe(1);
    expect(pool.requestCount(custom('DT'))).toBe(4);
    const unranked = new BoardPool({ beatmapId: 42, status: 'graveyard' } as never, [], 'lazer');
    expect(unranked.requestCount(DEFAULT_BOARD_QUERY)).toBe(0);
    expect(unranked.boardFor(DEFAULT_BOARD_QUERY)).toBeNull();
  });
});

describe('the boards as an export job keeps them', () => {
  it('counts a board that nobody asked for as none that failed', async () => {
    const { pool } = await load(bridgeOf({ '': [] }).bridge, DEFAULT_BOARD_QUERY);
    expect(pool.exported([custom('DT')])).toMatchObject([{ scores: null, incomplete: false }]);
  });

  it('counts none as failed while the osu! API is not set up', async () => {
    const { bridge } = bridgeOf({});
    const error = { code: 'API_NOT_CONFIGURED', message: 'x' };
    const invoke = async (channel: 'osuApi.beatmap', request: never) =>
      String(channel) === 'osuApi.leaderboard'
        ? { ok: false, error }
        : bridge.invoke(channel, request);
    const { pool } = await load({ invoke } as never, custom('DT'), [], [DEFAULT_BOARD_QUERY]);
    const none = { scores: null, incomplete: false };
    expect(pool.exported([custom('DT'), DEFAULT_BOARD_QUERY])).toMatchObject([none, none]);
  });

  it('keeps each filter once, and a filtered one for each order', async () => {
    const { bridge } = bridgeOf({ '': [score(1, 500)], DT: [score(2, 800)] });
    const dt = custom('DT', 'score');
    const { pool } = await load(bridge, DEFAULT_BOARD_QUERY, [], [dt, { ...dt, order: 'pp' }]);
    const kept = pool.exported([
      DEFAULT_BOARD_QUERY,
      { ...DEFAULT_BOARD_QUERY, order: 'score' },
      dt,
      { ...dt, order: 'pp' },
    ]);
    // The global board is one (its order is null); the filter's is made for each order.
    expect(kept.map((board) => board.order)).toEqual([null, 'score', 'pp']);
    expect(kept[0]!.scores!.map((entry) => entry.user.userId)).toEqual([1]);
  });

  it('draws the boards of a job from what it kept and asks nothing', () => {
    const job = new BoardPool({ beatmapId: 42, status: 'ranked' } as never, [], 'lazer');
    job.seed([
      {
        filter: JSON.stringify({ mode: 'global', combos: [], hd: true, sd: true, pf: true }),
        order: null,
        scores: [score(1, 500)],
        incomplete: true,
        limits: [],
      },
    ]);
    job.setPlay({ client: 'lazer', hasPp: true });
    expect(job.boardFor(DEFAULT_BOARD_QUERY)!.scores).toHaveLength(1);
    expect(job.incomplete(DEFAULT_BOARD_QUERY)).toBe(true);
    // A board the job does not keep has no scores.
    expect(job.boardFor(custom('DT'))).toBeNull();
  });
});

describe('a request that failed', () => {
  it('is asked again by an ask 30 s later, not by the ones before, and the others as always', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = ['DT'];
    const { bridge, calls } = bridgeOf(
      { DT: [score(2, 800)], NC: [score(3, 700)], HR: [score(4, 600)] },
      failing,
    );
    let time = 1000;
    const pool = new BoardPool(BEATMAP as never, [], 'lazer', new PlayWebsite(bridge, () => time));
    pool.setPlay({ client: 'lazer', hasPp: true });
    const dt = custom('DT');
    const asked = (mods: string) =>
      boardCalls(calls, 'osuApi.leaderboard').filter((one) => one === mods).length;
    await pool.ensure([dt]);
    expect(pool.incomplete(dt)).toBe(true);

    // Nothing to load or to wait for, and an edit of the project asks nothing.
    for (time of [1000, 15_000, 30_999]) {
      expect(pool.isAsked(dt)).toBe(true);
      expect(pool.isLoaded([dt])).toBe(true);
      await pool.ensure([dt]);
    }
    expect(asked('DT')).toBe(1);
    // A request not made yet does not wait for the one that failed.
    await pool.ensure([dt, custom('HR')]);
    expect(asked('HR')).toBe(1);
    expect(asked('DT')).toBe(1);

    // It fails again: the wait starts anew.
    time = 31_000;
    expect(pool.isAsked(dt)).toBe(false);
    expect(pool.isLoaded([dt])).toBe(false);
    await pool.ensure([dt]);
    expect(asked('DT')).toBe(2);
    time = 60_999;
    await pool.ensure([dt]);
    expect(asked('DT')).toBe(2);

    failing.length = 0;
    time = 61_000;
    await pool.ensure([dt]);
    expect(asked('DT')).toBe(3);
    expect(asked('NC')).toBe(1);
    expect(pool.incomplete(dt)).toBe(false);
  });

  it('is made again at once when the tries are forgotten, once for two asks', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = [''];
    const { bridge, calls } = bridgeOf({ '': [score(1, 900)] }, failing);
    const website = new PlayWebsite(bridge, () => 0);
    const pool = new BoardPool(BEATMAP as never, [], 'lazer', website);
    await pool.ensure([DEFAULT_BOARD_QUERY]);
    expect(pool.isLoaded([DEFAULT_BOARD_QUERY])).toBe(true);
    website.forgetTries();
    expect(pool.isLoaded([DEFAULT_BOARD_QUERY])).toBe(false);
    failing.length = 0;
    const again = [1, 2].map(() => pool.ensure([DEFAULT_BOARD_QUERY]));
    // On its way: waited for by the asks that would not have made it again too.
    expect(pool.isLoaded([DEFAULT_BOARD_QUERY])).toBe(false);
    await pool.ensure([DEFAULT_BOARD_QUERY]);
    expect(pool.merged(DEFAULT_BOARD_QUERY)?.scores).toHaveLength(1);
    await Promise.all(again);
    expect(boardCalls(calls, 'osuApi.leaderboard')).toHaveLength(2);
  });

  it('that is on its way again is waited for', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { bridge } = bridgeOf({}, ['']);
    let time = 0;
    const pool = new BoardPool(BEATMAP as never, [], 'lazer', new PlayWebsite(bridge, () => time));
    await pool.ensure([DEFAULT_BOARD_QUERY]);
    time = 30_000;
    const again = pool.ensure([DEFAULT_BOARD_QUERY]);
    expect(pool.isAsked(DEFAULT_BOARD_QUERY)).toBe(true);
    expect(pool.isLoaded([DEFAULT_BOARD_QUERY])).toBe(false);
    await again;
    expect(pool.isLoaded([DEFAULT_BOARD_QUERY])).toBe(true);
  });
});

describe('the rows of a leaderboard clip', () => {
  const rows = { edits: { [`s:${1 * 1000 + 500}`]: { shown: false } }, added: [] };

  it('make another board of the same scores and add no request', async () => {
    const { bridge, calls } = bridgeOf({ '': [score(1, 500), score(2, 900)] });
    const { pool } = await load(bridge);
    const asked = calls.length;
    const plain = pool.boardFor(DEFAULT_BOARD_QUERY)!;
    const changed = pool.boardFor({ ...DEFAULT_BOARD_QUERY, rows })!;
    expect(changed).not.toBe(plain);
    expect(changed.scores).toEqual(plain.scores);
    expect(changed.rows).toBe(rows);
    expect(plain.rows).toBeUndefined();
    // The same rows give the same board while the answers are the same.
    expect(pool.boardFor({ ...DEFAULT_BOARD_QUERY, rows })).toBe(changed);
    // Rows that change nothing are no rows.
    expect(pool.boardFor({ ...DEFAULT_BOARD_QUERY, rows: { edits: {}, added: [] } })).toBe(plain);
    expect(calls).toHaveLength(asked);
    expect(pool.requestCount({ ...DEFAULT_BOARD_QUERY, rows })).toBe(1);
  });

  it('keep the score of the play itself that the board leaves off, to be listed again', async () => {
    const { bridge } = bridgeOf({ '': [score(1, 500), score(2, 900)] });
    const { pool } = await load(bridge);
    pool.setPlay({
      client: 'lazer',
      hasPp: true,
      uploaded: { userId: 2, pp: 0.9, score: 900, mods: [], client: 'lazer' },
    });
    const board = pool.boardFor(DEFAULT_BOARD_QUERY)!;
    expect(board.scores.map((entry) => entry.user.userId)).toEqual([1]);
    expect(board.taken?.map((entry) => entry.user.userId)).toEqual([2]);
  });

  it('are kept for a bounded number of edits', async () => {
    const { bridge } = bridgeOf({ '': [score(1, 500)] });
    const { pool } = await load(bridge);
    const first = pool.boardFor({
      ...DEFAULT_BOARD_QUERY,
      rows: { edits: { 's:1': { pp: 1 } }, added: [] },
    })!;
    for (let i = 2; i < 200; i++) {
      pool.boardFor({ ...DEFAULT_BOARD_QUERY, rows: { edits: { 's:1': { pp: i } }, added: [] } });
    }
    // The oldest were let go: the first board is made again, as another object with the same content.
    const again = pool.boardFor({ ...DEFAULT_BOARD_QUERY, rows: first.rows! })!;
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });
});
