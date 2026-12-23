/**
 * The library's replays on a leaderboard (`BoardPool` with `Scores from` Local or Both): read once
 * for the play whatever the number of clips that list them, asked of no website, the replay being
 * played left out, limited by each clip's mods filter, and carried by an export job so that the
 * video lists exactly what the preview did.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY, boardRows, modsFilterFromOptions } from '@ord/core';
import type {
  BoardQuery,
  ExportBoard,
  ExportLocal,
  IpcChannel,
  IpcResult,
  OrdBridge,
  OsuScore,
  ReplayInfo,
} from '@ord/core';
import { replyOn } from '../../../test-support/website-answer.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import { libraryReplaysChanged } from '../src/playback/library-replays.ts';
import { askThrough } from '../src/playback/online-play.ts';
import type { Ask } from '../src/playback/online-play.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';

const MD5 = '0123456789abcdef0123456789abcdef';
const BEATMAP = { beatmapId: 42, status: 'ranked' } as never;
const UNRANKED = { beatmapId: 42, status: 'graveyard' } as never;

/** A content id of 32 hex digits made from `n`. */
const hash = (n: number): string => n.toString(16).padStart(32, '0');

/** A replay of the difficulty; what a test changes is given. */
function replay(n: number, change: Partial<ReplayInfo> = {}): ReplayInfo {
  return {
    id: `imported:${hash(n)}`,
    fileName: `${n}.osr`,
    beatmapMd5: MD5,
    playerName: `Local ${n}`,
    client: 'lazer',
    version: 30_000_000,
    mods: [],
    timestamp: 0,
    counts: { n300: 100, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
    score: 1_000_000 + n,
    maxCombo: 100,
    perfect: true,
    pp: 100 + n,
    ...change,
  };
}

/** A made-up score of the website of `user`, `pp` and `total`. */
function website(user: number, pp: number, total: number): OsuScore {
  return {
    scoreId: user * 1000 + total,
    legacyScoreId: null,
    user: { userId: user, username: `Web ${user}`, countryCode: null, avatarUrl: null },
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

const WEBSITE = [website(1, 500, 5_000_000), website(2, 150, 900_000)];

/**
 * A bridge answering the library's replays and the website's global leaderboard, logging the calls.
 * `lists` is what the library lists (it filters by the MD5 asked for, as the real one does).
 */
function bridgeOf(lists: ReplayInfo[], failing = false) {
  const control = { failing };
  const calls: { channel: IpcChannel; request: unknown }[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async (channel, request) => {
      if (channel === 'osuApi.status') {
        return { ok: true, value: { state: 'connected' } } as IpcResult<never>;
      }
      calls.push({ channel, request });
      if (channel === 'library.listReplays') {
        if (control.failing) {
          return { ok: false, error: { code: 'INTERNAL', message: 'x' } } as IpcResult<never>;
        }
        const md5 = (request as { beatmapMd5?: string }).beatmapMd5;
        const value = lists.filter((info) => md5 === undefined || info.beatmapMd5 === md5);
        return { ok: true, value } as IpcResult<never>;
      }
      if (channel === 'osuApi.leaderboard') {
        // A request with mods lists another player, as the website lists other scores for them.
        const mods = (request as { mods?: string[] }).mods ?? [];
        const scores = mods.length > 0 ? [website(3, 90, 700_000)] : WEBSITE;
        return {
          ok: true,
          value: replyOn(channel, { beatmapId: 42, mods, scores }),
        } as IpcResult<never>;
      }
      return { ok: false, error: { code: 'INTERNAL', message: 'x' } } as IpcResult<never>;
    },
  };
  return { bridge, calls, control };
}

const count = (calls: { channel: IpcChannel }[], channel: IpcChannel): number =>
  calls.filter((call) => call.channel === channel).length;

const LOCAL: BoardQuery = { ...DEFAULT_BOARD_QUERY, scoresFrom: 'local' };
const BOTH: BoardQuery = { ...DEFAULT_BOARD_QUERY, scoresFrom: 'both' };

/** A pool for the play that has been given the replays of the library. */
function poolOf(
  bridge: Pick<OrdBridge, 'invoke'>,
  options: { beatmap?: never; playedId?: string | null; md5?: string } = {},
): BoardPool {
  const pool = new BoardPool(options.beatmap ?? BEATMAP, [], 'lazer', new PlayWebsite(bridge), {
    ask: askThrough(bridge),
    md5: options.md5 ?? MD5,
    playedId: options.playedId ?? null,
  });
  pool.setPlay({ client: 'lazer', hasPp: true });
  return pool;
}

/** The names a board lists by pp, best first (the website's scores and the replays alike). */
function listed(pool: BoardPool, query: BoardQuery): string[] {
  const board = pool.boardFor(query);
  const rows = [
    ...(board?.scores ?? []).map((s) => [s.user.username, s.pp ?? 0] as const),
    ...(board?.local ?? []).map((row) => [row.name, row.pp ?? 0] as const),
  ];
  return rows.sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

afterEach(() => vi.restoreAllMocks());

describe('the players a library replay’s row can show the picture of', () => {
  /** The pictures a row of `name` would show: the player's, a website player's or none. */
  async function pictureOf(name: string, query: BoardQuery = BOTH): Promise<number | undefined> {
    const { bridge } = bridgeOf([replay(1, { playerName: name })]);
    const pool = poolOf(bridge);
    pool.setPlay({ client: 'lazer', hasPp: true, player: { userId: 500, name: 'Me' } });
    await pool.ensure([query]);
    pool.setMatched([query]);
    return boardRows(pool.boardFor(query)!, { client: 'lazer' }).find(
      (entry) => entry.origin === 'local',
    )?.row.pictureOf;
  }

  it('are the play’s own player and the players of the scores loaded for it, by name in any case', async () => {
    expect(await pictureOf('Me')).toBe(500);
    expect(await pictureOf('ME')).toBe(500);
    // The website's scores of the test are Web 1 and Web 2.
    expect(await pictureOf('web 2')).toBe(2);
    expect(await pictureOf('WEB 1')).toBe(1);
  });

  it('are not those of a name nobody has, and need no request of the website beyond the board’s', async () => {
    expect(await pictureOf('Nobody')).toBeUndefined();
    const { bridge, calls } = bridgeOf([replay(1, { playerName: 'web 2' })]);
    const pool = poolOf(bridge);
    await pool.ensure([BOTH]);
    const asked = calls.map((call) => call.channel);
    expect(asked.filter((channel) => channel === 'osuApi.leaderboard')).toHaveLength(1);
    expect(asked.filter((channel) => /user|picture/i.test(channel))).toEqual([]);
  });

  it('follow the scores as they arrive: a board of the replays alone knows the players of another board', async () => {
    const { bridge } = bridgeOf([replay(1, { playerName: 'web 1' })]);
    const pool = poolOf(bridge);
    await pool.ensure([LOCAL]);
    pool.setMatched([LOCAL]);
    const before = boardRows(pool.boardFor(LOCAL)!, { client: 'lazer' })[0]!.row.pictureOf;
    expect(before).toBeUndefined();
    // Another clip's board brings the website's scores in.
    await pool.ensure([DEFAULT_BOARD_QUERY]);
    pool.setMatched([LOCAL, DEFAULT_BOARD_QUERY]);
    expect(boardRows(pool.boardFor(LOCAL)!, { client: 'lazer' })[0]!.row.pictureOf).toBe(1);
  });

  it('are only those of the boards whose pictures are fetched: a player of another request is not one', async () => {
    const dt: BoardQuery = {
      ...DEFAULT_BOARD_QUERY,
      mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'DT' }),
    };
    const { bridge } = bridgeOf([
      replay(1, { playerName: 'Web 3' }),
      replay(2, { playerName: 'Web 1' }),
    ]);
    const pool = poolOf(bridge);
    // Both boards are answered; only the global one is shown, so only its players have pictures.
    await pool.ensure([BOTH, dt]);
    pool.setMatched([BOTH]);
    const pictures = () =>
      Object.fromEntries(
        boardRows(pool.boardFor(BOTH)!, { client: 'lazer' })
          .filter((entry) => entry.origin === 'local')
          .map((entry) => [entry.row.username, entry.row.pictureOf]),
      );
    expect(pictures()).toEqual({ 'Web 3': undefined, 'Web 1': 1 });
    // Once the board of the other request is shown too, its players have theirs.
    pool.setMatched([BOTH, dt]);
    expect(pictures()).toEqual({ 'Web 3': 3, 'Web 1': 1 });
  });

  it('give the play’s player a name first, then the lowest user id, whatever the order of the answers', async () => {
    const { bridge } = bridgeOf([replay(1, { playerName: 'sAmE' })]);
    const named = (id: number, name: string): OsuScore => {
      const score = website(id, 100 + id, 1_000 + id);
      score.user.username = name;
      return score;
    };
    const pictureWith = async (
      answer: OsuScore[],
      player?: { userId: number; name: string },
    ): Promise<number | undefined> => {
      const invoke = (channel: IpcChannel, request: never) =>
        channel === 'osuApi.leaderboard'
          ? { ok: true, value: replyOn(channel, { scores: answer }) }
          : bridge.invoke(channel, request);
      const pool = poolOf({ invoke } as unknown as typeof bridge);
      pool.setPlay({ client: 'lazer', hasPp: true, ...(player === undefined ? {} : { player }) });
      await pool.ensure([BOTH]);
      pool.setMatched([BOTH]);
      return boardRows(pool.boardFor(BOTH)!, { client: 'lazer' }).find(
        (entry) => entry.origin === 'local',
      )!.row.pictureOf;
    };
    // Two players whose names differ only by case, answered in either order.
    expect(await pictureWith([named(9, 'Same'), named(4, 'SAME')])).toBe(4);
    expect(await pictureWith([named(4, 'SAME'), named(9, 'Same')])).toBe(4);
    // The play's player is before them, though their id is the higher.
    const own = { userId: 9, name: 'Same' };
    expect(await pictureWith([named(4, 'SAME')], own)).toBe(9);
    expect(await pictureWith([named(4, 'SAME'), named(9, 'Same')], own)).toBe(9);
  });
});

describe('the boards of a pool changing', () => {
  it('is told to a listener when the library’s replays come, and not when nothing new did', async () => {
    const { bridge } = bridgeOf([replay(1), replay(2)]);
    const pool = poolOf(bridge);
    const changed = vi.fn();
    const stop = pool.onChange(changed);
    await pool.ensure([LOCAL]);
    expect(changed).toHaveBeenCalled();
    const told = changed.mock.calls.length;
    // The same replays again make no other board.
    await pool.ensure([LOCAL]);
    expect(changed).toHaveBeenCalledTimes(told);
    // A listener that stopped is not told any more.
    stop();
    pool.setPlay(null);
    expect(changed).toHaveBeenCalledTimes(told);
  });
});

describe('a board of local replays', () => {
  it('asks the website for nothing and reads the library once, for every clip that lists them', async () => {
    const { bridge, calls } = bridgeOf([replay(1), replay(2)]);
    const pool = poolOf(bridge);
    const other: BoardQuery = { ...LOCAL, order: 'score', size: 50 };
    await pool.ensure([LOCAL, other]);
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(1);
    expect(calls.find((call) => call.channel === 'library.listReplays')!.request).toEqual({
      beatmapMd5: MD5,
    });
    // Not one request of the website: 0 requests.
    expect(count(calls, 'osuApi.leaderboard')).toBe(0);
    expect(pool.requestCount(LOCAL)).toBe(0);
    expect(listed(pool, LOCAL)).toEqual(['Local 2', 'Local 1']);
  });

  it('is asked for only by a clip that lists them: a board of the website reads no library', async () => {
    const { bridge, calls } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge);
    await pool.ensure([DEFAULT_BOARD_QUERY]);
    expect(count(calls, 'library.listReplays')).toBe(0);
    expect(count(calls, 'osuApi.leaderboard')).toBe(1);
    expect(pool.boardFor(DEFAULT_BOARD_QUERY)!.local).toBeUndefined();
    // A clip that lists them later reads the library then, and the website is not asked again.
    await pool.ensure([DEFAULT_BOARD_QUERY, BOTH]);
    expect(count(calls, 'library.listReplays')).toBe(1);
    expect(count(calls, 'osuApi.leaderboard')).toBe(1);
  });

  it('leaves out the replay being played, and the replays of other difficulties', async () => {
    const { bridge } = bridgeOf([replay(1), replay(2), replay(3, { beatmapMd5: 'f'.repeat(32) })]);
    const pool = poolOf(bridge, { playedId: `stable:${hash(1)}` });
    await pool.ensure([LOCAL]);
    expect(pool.boardFor(LOCAL)!.local!.map((row) => row.name)).toEqual(['Local 2']);
  });

  it('knows when the replays are read, and whether a board is on its way', async () => {
    const { bridge } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge);
    expect(pool.isAsked(LOCAL)).toBe(false);
    expect(pool.isLoaded([LOCAL])).toBe(false);
    const done = pool.ensure([LOCAL]);
    expect(pool.isAsked(LOCAL)).toBe(true);
    expect(pool.isLoaded([LOCAL])).toBe(false);
    await done;
    expect(pool.isLoaded([LOCAL])).toBe(true);
  });

  it('gives the same object for the same settings, and changes it when the replays come', async () => {
    const { bridge } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge);
    const before = pool.boardFor(LOCAL);
    expect(before!.local).toEqual([]);
    const version = pool.version;
    await pool.ensure([LOCAL]);
    expect(pool.version).toBeGreaterThan(version);
    const after = pool.boardFor(LOCAL);
    expect(after).not.toBe(before);
    expect(pool.boardFor(LOCAL)).toBe(after);
    expect(pool.boardFor({ ...LOCAL })).toBe(after);
  });

  it('lists the replays of a difficulty the website does not rank', async () => {
    const { bridge, calls } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge, { beatmap: UNRANKED });
    await pool.ensure([LOCAL, BOTH, DEFAULT_BOARD_QUERY]);
    expect(pool.boardFor(LOCAL)!.local).toHaveLength(1);
    // Both lists the replays where the website has no leaderboard.
    expect(pool.boardFor(BOTH)).toMatchObject({ scores: [] });
    expect(pool.boardFor(BOTH)!.local).toHaveLength(1);
    // The website's own board is none.
    expect(pool.boardFor(DEFAULT_BOARD_QUERY)).toBeNull();
    expect(count(calls, 'osuApi.leaderboard')).toBe(0);
  });

  it('lists no replay when the library cannot list them, says so, and reads again the next time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { bridge, calls, control } = bridgeOf([replay(1)], true);
    const pool = poolOf(bridge);
    await pool.ensure([LOCAL]);
    expect(pool.boardFor(LOCAL)!.local).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    // A failed read is not an answer: the board is not taken for loaded, and the next ask reads
    // again.
    expect(pool.isLoaded([LOCAL])).toBe(false);
    // Still failing: read again, and the console is not told a second time.
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(2);
    expect(warn).toHaveBeenCalledOnce();
    control.failing = false;
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(3);
    expect(pool.isLoaded([LOCAL])).toBe(true);
    expect(pool.boardFor(LOCAL)!.local?.map((row) => row.name)).toEqual(['Local 1']);
  });

  it('reads the replays again once the library says they changed, and only then', async () => {
    const lists = [replay(1, { pp: null })];
    const { bridge, calls } = bridgeOf(lists);
    const pool = poolOf(bridge);
    await pool.ensure([LOCAL]);
    expect(pool.boardFor(LOCAL)!.local?.map((row) => [row.name, row.pp])).toEqual([
      ['Local 1', null],
    ]);
    // Nothing changed: asking again reads nothing and keeps the board.
    const board = pool.boardFor(LOCAL);
    const version = pool.version;
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(1);
    expect(pool.boardFor(LOCAL)).toBe(board);
    // A replay came and the pp of the first was worked out.
    lists[0] = replay(1, { pp: 77 });
    lists.push(replay(2));
    libraryReplaysChanged();
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(2);
    expect(pool.version).toBeGreaterThan(version);
    expect(pool.boardFor(LOCAL)!.local?.map((row) => [row.name, row.pp])).toEqual([
      ['Local 1', 77],
      ['Local 2', 102],
    ]);
    // The library announced a change that left the rows as they were: the board stays.
    const same = pool.boardFor(LOCAL);
    libraryReplaysChanged();
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(3);
    expect(pool.boardFor(LOCAL)).toBe(same);
  });

  it('counts rows read before the library changed as not asked and not loaded, until read again', async () => {
    const { bridge } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge);
    expect(pool.isAsked(LOCAL)).toBe(false);
    await pool.ensure([LOCAL]);
    expect(pool.isAsked(LOCAL)).toBe(true);
    expect(pool.isLoaded([LOCAL])).toBe(true);
    libraryReplaysChanged();
    // What the studio's follower asks.
    expect(pool.isAsked(LOCAL)).toBe(false);
    expect(pool.isAsked(BOTH)).toBe(false);
    expect(pool.isLoaded([LOCAL])).toBe(false);
    const reading = pool.ensure([LOCAL]);
    // Being read again counts as asked, not as loaded.
    expect(pool.isAsked(LOCAL)).toBe(true);
    expect(pool.isLoaded([LOCAL])).toBe(false);
    await reading;
    expect(pool.isAsked(LOCAL)).toBe(true);
    expect(pool.isLoaded([LOCAL])).toBe(true);
  });

  it('reads once more when the library changes during a read, even if the rows are the same', async () => {
    let reads = 0;
    const ask = (async () => {
      reads++;
      // The library's replays change while the first read is under way; it returns what it had.
      if (reads === 1) libraryReplaysChanged();
      return [replay(1)];
    }) as Ask;
    const pool = new BoardPool(BEATMAP, [], 'lazer', null, { md5: MD5, playedId: null, ask });
    pool.setPlay({ client: 'lazer', hasPp: true });
    await pool.ensure([LOCAL]);
    expect(reads).toBe(2);
    expect(pool.isAsked(LOCAL)).toBe(true);
    expect(pool.isLoaded([LOCAL])).toBe(true);
    await pool.ensure([LOCAL]);
    expect(reads).toBe(2);
  });

  it('stops reading after a few reads when changes keep coming, and is read again at the next ask', async () => {
    let reads = 0;
    const ask = (async () => {
      reads++;
      libraryReplaysChanged();
      return [replay(1)];
    }) as Ask;
    const pool = new BoardPool(BEATMAP, [], 'lazer', null, { md5: MD5, playedId: null, ask });
    pool.setPlay({ client: 'lazer', hasPp: true });
    await pool.ensure([LOCAL]);
    expect(reads).toBe(4);
    expect(pool.isLoaded([LOCAL])).toBe(false);
    await pool.ensure([LOCAL]);
    expect(reads).toBe(8);
  });

  it('takes a read that throws for a failed one, and reads again the next time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let reads = 0;
    const ask = (async () => {
      reads++;
      if (reads === 1) throw new Error('gone');
      return [replay(1)];
    }) as Ask;
    const pool = new BoardPool(BEATMAP, [], 'lazer', null, { md5: MD5, playedId: null, ask });
    pool.setPlay({ client: 'lazer', hasPp: true });
    await pool.ensure([LOCAL]);
    expect(warn).toHaveBeenCalledOnce();
    expect(pool.isLoaded([LOCAL])).toBe(false);
    expect(pool.isAsked(LOCAL)).toBe(false);
    await pool.ensure([LOCAL]);
    expect(reads).toBe(2);
    expect(pool.isLoaded([LOCAL])).toBe(true);
    expect(pool.boardFor(LOCAL)!.local).toHaveLength(1);
  });

  it('keeps the rows it has when a later read fails, and reads once more after', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { bridge, calls, control } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge);
    await pool.ensure([LOCAL]);
    libraryReplaysChanged();
    control.failing = true;
    await pool.ensure([LOCAL]);
    expect(pool.boardFor(LOCAL)!.local).toHaveLength(1);
    control.failing = false;
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(3);
    await pool.ensure([LOCAL]);
    expect(count(calls, 'library.listReplays')).toBe(3);
  });

  it('lists a replay only where the clip’s mods filter lists its mods', async () => {
    const { bridge } = bridgeOf([
      replay(1, { mods: [{ acronym: 'DT' }] }),
      replay(2, { mods: [{ acronym: 'HR' }] }),
      replay(3),
    ]);
    const pool = poolOf(bridge);
    const dt: BoardQuery = {
      ...LOCAL,
      mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'DT' }),
    };
    await pool.ensure([LOCAL, dt]);
    expect(pool.boardFor(LOCAL)!.local).toHaveLength(3);
    expect(pool.boardFor(dt)!.local!.map((row) => row.name)).toEqual(['Local 1']);
    // Still not a request of the website, whatever the filter names.
    expect(pool.requestCount(dt)).toBe(0);
  });
});

describe('a board of both', () => {
  it('lists the website’s scores and the replays, and asks the website as a board of it would', async () => {
    const { bridge, calls } = bridgeOf([replay(1), replay(2)]);
    const pool = poolOf(bridge);
    await pool.ensure([DEFAULT_BOARD_QUERY, BOTH, LOCAL]);
    // One request of the website for both boards that list its scores; one reading of the library.
    expect(count(calls, 'osuApi.leaderboard')).toBe(1);
    expect(count(calls, 'library.listReplays')).toBe(1);
    expect(pool.requestCount(BOTH)).toBe(1);
    expect(listed(pool, BOTH)).toEqual(['Web 1', 'Web 2', 'Local 2', 'Local 1']);
    expect(pool.boardFor(BOTH)!.scores.map((s) => s.user.username)).toEqual(['Web 1', 'Web 2']);
    expect(pool.boardFor(DEFAULT_BOARD_QUERY)!.local).toBeUndefined();
  });

  it('is its own board, with the same scores as the website’s', async () => {
    const { bridge } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge);
    await pool.ensure([DEFAULT_BOARD_QUERY, BOTH]);
    expect(pool.boardFor(BOTH)).not.toBe(pool.boardFor(DEFAULT_BOARD_QUERY));
    expect(pool.boardFor(BOTH)!.scores).toEqual(pool.boardFor(DEFAULT_BOARD_QUERY)!.scores);
  });
});

describe('the replays as an export job keeps them', () => {
  it('keeps the rows exactly when a board lists them, and no board of the website for Local alone', async () => {
    const { bridge } = bridgeOf([replay(1)]);
    const pool = poolOf(bridge);
    const queries = [DEFAULT_BOARD_QUERY, BOTH, LOCAL];
    await pool.ensure(queries);
    expect(pool.exportedLocal([DEFAULT_BOARD_QUERY])).toBeNull();
    expect(pool.exportedLocal(queries)!.rows.map((row) => row.name)).toEqual(['Local 1']);
    // The website's board of one filter, once: Local adds none of its own.
    expect(pool.exported(queries)).toHaveLength(1);
    expect(pool.exported([LOCAL])).toEqual([]);
  });

  it('is what the video draws: a pool made of the job lists the same rows as the preview, asking nothing', async () => {
    const { bridge } = bridgeOf([replay(1), replay(2), replay(3, { client: 'stable' })]);
    const preview = poolOf(bridge, { playedId: `imported:${hash(2)}` });
    const queries = [DEFAULT_BOARD_QUERY, BOTH, LOCAL];
    await preview.ensure(queries);
    preview.setMatched(queries);
    const boards = preview.exported(queries);
    const local = preview.exportedLocal(queries);
    // The job travels as JSON.
    const job = JSON.parse(JSON.stringify({ boards, local })) as {
      boards: ExportBoard[];
      local: ExportLocal | null;
    };

    const drawn = new BoardPool(BEATMAP, [], 'lazer');
    drawn.setPlay({ client: 'lazer', hasPp: true });
    drawn.seed(job.boards, job.local);
    for (const query of queries) {
      expect(drawn.boardFor(query)).toEqual(preview.boardFor(query));
    }
    // Nothing is asked of a pool that has no way to ask, and the rows need no reading.
    expect(drawn.isLoaded([LOCAL])).toBe(true);
    // The replay being played is not among them; a replay of the other client is.
    expect(drawn.boardFor(BOTH)!.local!.map((row) => row.name)).toEqual(['Local 1', 'Local 3']);
  });

  it('keeps the match in the job: the pool made of it gives the replay the same player’s picture', async () => {
    const { bridge } = bridgeOf([
      replay(1, { playerName: 'WEB 2' }),
      replay(2, { playerName: 'me' }),
    ]);
    const preview = poolOf(bridge);
    preview.setPlay({ client: 'lazer', hasPp: true, player: { userId: 500, name: 'Me' } });
    const queries = [DEFAULT_BOARD_QUERY, LOCAL];
    await preview.ensure(queries);
    preview.setMatched(queries);
    const job = JSON.parse(
      JSON.stringify({
        boards: preview.exported(queries),
        local: preview.exportedLocal(queries),
      }),
    ) as { boards: ExportBoard[]; local: ExportLocal | null };

    const drawn = new BoardPool(BEATMAP, [], 'lazer');
    drawn.setPlay({ client: 'lazer', hasPp: true, player: { userId: 500, name: 'Me' } });
    // What a video is made of: a pool made from a job takes its players from the seeded boards.
    drawn.seed(job.boards, job.local);
    const pictures = (pool: BoardPool) =>
      boardRows(pool.boardFor(LOCAL)!, { client: 'lazer' })
        .filter((entry) => entry.origin === 'local')
        .map((entry) => [entry.row.username, entry.row.pictureOf]);
    expect(pictures(drawn)).toEqual(pictures(preview));
    expect(pictures(drawn)).toEqual(
      expect.arrayContaining([
        ['WEB 2', 2],
        ['me', 500],
      ]),
    );
  });

  it('refuses to be told which boards are shown once it is made from a job', () => {
    const drawn = new BoardPool(BEATMAP, [], 'lazer');
    drawn.seed([], null);
    expect(() => drawn.setMatched([LOCAL])).toThrow(/made of a job/);
  });

  it('lists nothing from a job that kept no rows', () => {
    const drawn = new BoardPool(BEATMAP, [], 'lazer');
    drawn.setPlay({ client: 'lazer', hasPp: true });
    drawn.seed([], null);
    expect(drawn.boardFor(LOCAL)!.local).toEqual([]);
    expect(drawn.isLoaded([LOCAL])).toBe(true);
  });
});
