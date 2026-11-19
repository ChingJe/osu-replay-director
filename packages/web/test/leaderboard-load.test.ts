/**
 * How a leaderboard is loaded with a mods filter: one request for the global one, else every
 * request the filter names (what the API client kept first, then the others in turn), the answers
 * merged, a failed request leaving a warning and the others' scores, and nothing asked when
 * the filter names no combination.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MODS_FILTER,
  LEADERBOARD_SIZE,
  leaderboardRequests,
  modsFilterFromOptions,
} from '@ord/core';
import type { IpcChannel, IpcResult, OrdBridge, OsuScore } from '@ord/core';
import { askOnlineParts, askThrough } from '../src/playback/online-play.ts';
import type { LeaderboardQuery } from '../src/playback/online-play.ts';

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

interface Call {
  channel: IpcChannel;
  mods: string[];
}

/**
 * A bridge answering the website's channels: `boards` by the mods asked for (written as one text,
 * `DTHD`; the scores of the one request), `kept` the texts the cache already has, `failing` the
 * texts whose request fails. It logs the calls.
 */
function bridgeOf(boards: Record<string, OsuScore[]>, kept: string[] = [], failing: string[] = []) {
  const calls: Call[] = [];
  const bridge: Pick<OrdBridge, 'invoke'> = {
    invoke: async (channel, request) => {
      const asked = request as { mods?: string[]; md5?: string };
      if (channel === 'osuApi.beatmap') return { ok: true, value: BEATMAP } as IpcResult<never>;
      calls.push({ channel, mods: asked.mods ?? [] });
      const text = (asked.mods ?? []).join('');
      const scores = boards[text] ?? [];
      if (channel === 'osuApi.cachedLeaderboard') {
        const value = kept.includes(text) ? { beatmapId: 42, mods: asked.mods, scores } : null;
        return { ok: true, value } as IpcResult<never>;
      }
      if (channel === 'osuApi.leaderboard') {
        if (failing.includes(text)) {
          return {
            ok: false,
            error: { code: 'API_RATE_LIMITED', message: 'x' },
          } as IpcResult<never>;
        }
        return { ok: true, value: { beatmapId: 42, mods: asked.mods, scores } } as IpcResult<never>;
      }
      return { ok: false, error: { code: 'INTERNAL', message: 'x' } } as IpcResult<never>;
    },
  };
  return { bridge, calls };
}

function load(
  bridge: Pick<OrdBridge, 'invoke'>,
  query?: LeaderboardQuery,
  replayMods: string[] = [],
) {
  return askOnlineParts(askThrough(bridge), {
    md5: MD5,
    playerName: 'Auto',
    online: true,
    replayMods,
    client: 'lazer',
    ...(query === undefined ? {} : { query }),
  });
}

const custom = (combos: string, order: 'pp' | 'score' = 'score'): LeaderboardQuery => ({
  order,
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
          ? Promise.resolve({ ok: true, value: { beatmapId: 42, status: 'graveyard' } })
          : bridge.invoke(channel as never, request as never),
    } as Pick<OrdBridge, 'invoke'>;
    expect((await load(unranked, custom('DT'))).leaderboard).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('a leaderboard with a mods filter', () => {
  it('asks the cache for every request first, then the website for the others in turn', async () => {
    const requests = leaderboardRequests(custom('DT').mods, []).map((mods) => mods.join(''));
    expect(requests).toHaveLength(12);
    const kept = [requests[3]!, requests[7]!];
    const { bridge, calls } = bridgeOf({}, kept);
    await load(bridge, custom('DT'));
    expect(boardCalls(calls, 'osuApi.cachedLeaderboard')).toEqual(requests);
    // The calls to the cache all come before those to the website, which skip what was kept.
    const firstWebsite = calls.findIndex((call) => call.channel === 'osuApi.leaderboard');
    expect(
      calls.slice(0, firstWebsite).every((call) => call.channel === 'osuApi.cachedLeaderboard'),
    ).toBe(true);
    expect(boardCalls(calls, 'osuApi.leaderboard')).toEqual(
      requests.filter((text) => !kept.includes(text)),
    );
    expect(calls.every((call) => !call.mods.includes('CL') && call.mods.length > 0)).toBe(true);
  });

  it('asks for the limit every leaderboard of the application shares', async () => {
    const seen: unknown[] = [];
    const bridge: Pick<OrdBridge, 'invoke'> = {
      invoke: async (channel, request) => {
        if (channel === 'osuApi.beatmap') return { ok: true, value: BEATMAP } as IpcResult<never>;
        seen.push((request as { limit: number }).limit);
        return { ok: true, value: { scores: [] } } as IpcResult<never>;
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
    const mods: LeaderboardQuery['mods'] = {
      ...DEFAULT_MODS_FILTER,
      mode: 'replay',
      hd: false,
      sd: false,
      pf: false,
    };
    await load(bridge, { order: 'score', mods }, ['HD', 'NC', 'CL']);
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
    const { bridge } = bridgeOf(
      { DT: [score(1, 900)], NC: [score(2, 800)] },
      [],
      ['NC', 'DTHD', 'DTSD'],
    );
    const parts = await load(bridge, custom('DT'));
    expect(parts.leaderboard?.map((entry) => entry.user.userId)).toEqual([1]);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain('The leaderboard is incomplete');
  });

  it('has no leaderboard when every request fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = leaderboardRequests(custom('DT').mods, []).map((mods) => mods.join(''));
    const { bridge } = bridgeOf({}, [], failing);
    expect((await load(bridge, custom('DT'))).leaderboard).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('counts a kept answer as an answer when the website is not asked', async () => {
    const { bridge, calls } = bridgeOf({ NM: [score(1, 500)] }, ['NM']);
    const mods: LeaderboardQuery['mods'] = {
      ...DEFAULT_MODS_FILTER,
      mode: 'custom',
      combos: [''],
      hd: false,
      sd: false,
      pf: false,
    };
    const parts = await load(bridge, { order: 'score', mods });
    expect(parts.leaderboard).toHaveLength(1);
    expect(boardCalls(calls, 'osuApi.leaderboard')).toEqual([]);
  });
});
