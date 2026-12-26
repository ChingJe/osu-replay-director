/**
 * The library screen's online parts that are pure or only call the bridge: which API states
 * allow requests, how a difficulty's leaderboard is asked for (by MD5, then by beatmap id) and
 * what a beatmap the website does not rank gives, and the website's links. Beatmaps are
 * made up. Also the bounded wait for a downloaded replay to be listed.
 */
import { LEADERBOARD_SIZE } from '@ord/core';
import type { OsuBeatmap, OsuLeaderboard } from '@ord/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replyOn } from '../../../test-support/website-answer.ts';
import { isApiUsable } from '../src/playback/api-usable.ts';
import {
  LeaderboardLoads,
  RATE_LIMITED_KEEP_MS,
  SETTLE_MS,
  fetchLeaderboard,
  peekLeaderboard,
  websiteUrl,
} from '../src/shell/detail/leaderboard-tab.ts';
import type { LeaderboardState } from '../src/shell/detail/leaderboard-tab.ts';
import { statusText } from '../src/ui/score-parts.ts';
import { IpcCallError } from '../src/ipc.ts';
import { PendingReveal, REVEAL_WAIT_MS } from '../src/shell/online/library-online.ts';

const MD5 = '0123456789abcdef0123456789abcdef';

function beatmap(status: OsuBeatmap['status']): OsuBeatmap {
  return {
    beatmapId: 11,
    beatmapsetId: 22,
    md5: MD5,
    version: 'Made-up Insane',
    title: 'Made-up Song',
    artist: 'Made-up Artist',
    creator: 'Made-up Mapper',
    status,
    maxCombo: 500,
    playCount: 10,
    passCount: 5,
    favouriteCount: 1,
    rankedDate: null,
  };
}

const BOARD: OsuLeaderboard = { beatmapId: 11, mods: [], scores: [], fetchedAt: 0 };

/** A bridge answering each channel from `answers`; the calls are kept in `calls`. */
function stubBridge(answers: Record<string, unknown>): { channel: string; request: unknown }[] {
  const calls: { channel: string; request: unknown }[] = [];
  vi.stubGlobal('window', {
    ord: {
      invoke: (channel: string, request: unknown) => {
        calls.push({ channel, request });
        const value = answers[channel];
        return Promise.resolve(
          value instanceof IpcCallError
            ? { ok: false, error: { code: value.code, message: value.message } }
            : { ok: true, value: replyOn(channel, value) },
        );
      },
    },
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isApiUsable', () => {
  it('allows requests once credentials are stored, also when the last test failed', () => {
    expect(isApiUsable('connected')).toBe(true);
    expect(isApiUsable('invalidCredentials')).toBe(true);
    expect(isApiUsable('unreachable')).toBe(true);
    expect(isApiUsable('notConfigured')).toBe(false);
    expect(isApiUsable('keychainUnavailable')).toBe(false);
    expect(isApiUsable('newerFile')).toBe(false);
  });
});

describe('fetchLeaderboard', () => {
  it('looks the difficulty up by MD5, then asks for its top scores with no mod filter', async () => {
    const calls = stubBridge({
      'osuApi.beatmap': beatmap('ranked'),
      'osuApi.leaderboard': BOARD,
    });
    expect(await fetchLeaderboard(MD5)).toEqual({
      kind: 'ready',
      beatmap: beatmap('ranked'),
      board: BOARD,
    });
    expect(calls).toEqual([
      { channel: 'osuApi.beatmap', request: { md5: MD5 } },
      {
        channel: 'osuApi.leaderboard',
        request: { beatmapId: 11, mods: [], limit: LEADERBOARD_SIZE },
      },
    ]);
  });

  it('asks for no leaderboard of a beatmap the website does not have', async () => {
    const calls = stubBridge({ 'osuApi.beatmap': null });
    expect(await fetchLeaderboard(MD5)).toEqual({ kind: 'notOnWebsite' });
    expect(calls.map((call) => call.channel)).toEqual(['osuApi.beatmap']);
  });

  it('asks for no leaderboard of a beatmap without one', async () => {
    for (const status of ['graveyard', 'wip', 'pending'] as const) {
      const calls = stubBridge({ 'osuApi.beatmap': beatmap(status) });
      expect(await fetchLeaderboard(MD5)).toEqual({ kind: 'unranked', beatmap: beatmap(status) });
      expect(calls).toHaveLength(1);
    }
    for (const status of ['ranked', 'approved', 'qualified', 'loved'] as const) {
      stubBridge({ 'osuApi.beatmap': beatmap(status), 'osuApi.leaderboard': BOARD });
      expect((await fetchLeaderboard(MD5)).kind, status).toBe('ready');
    }
  });

  it('fails with the error of the call, so that the tab can tell a rate limit apart', async () => {
    stubBridge({
      'osuApi.beatmap': beatmap('ranked'),
      'osuApi.leaderboard': new IpcCallError('API_RATE_LIMITED', 'Too many requests.'),
    });
    await expect(fetchLeaderboard(MD5)).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
  });
});

describe('the website’s beatmaps', () => {
  it('link to the difficulty on its set’s page', () => {
    expect(websiteUrl({ beatmapId: 11, beatmapsetId: 22 })).toBe(
      'https://osu.ppy.sh/beatmapsets/22#osu/11',
    );
  });

  it('name their state as a sentence says it', () => {
    expect(statusText('graveyard')).toBe('graveyarded');
    expect(statusText('wip')).toBe('a work in progress');
    expect(statusText('pending')).toBe('pending');
    expect(statusText('loved')).toBe('loved');
  });
});

describe('waiting for a downloaded replay to be listed', () => {
  function setup(listed: string[]) {
    vi.useFakeTimers();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    const shown: string[] = [];
    const reveal = new PendingReveal<string>(
      (id) => (listed.includes(id) ? id : null),
      (id) => shown.push(id),
    );
    return { reveal, shown };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('selects a replay that is already listed at once', async () => {
    const { reveal, shown } = setup(['imported:a']);
    expect(await reveal.wait('imported:a')).toBe('imported:a');
    expect(shown).toEqual(['imported:a']);
  });

  it('selects the replay when the library lists it', async () => {
    const listed: string[] = [];
    const { reveal, shown } = setup(listed);
    const waiting = reveal.wait('imported:a');
    vi.advanceTimersByTime(REVEAL_WAIT_MS - 1);
    listed.push('imported:a');
    reveal.listed();
    expect(await waiting).toBe('imported:a');
    expect(shown).toEqual(['imported:a']);
  });

  it('gives up after a few seconds, and selects nothing afterwards', async () => {
    const listed: string[] = [];
    const { reveal, shown } = setup(listed);
    const waiting = reveal.wait('imported:a');
    vi.advanceTimersByTime(REVEAL_WAIT_MS);
    expect(await waiting).toBeNull();
    listed.push('imported:a');
    reveal.listed();
    expect(shown).toEqual([]);
  });

  it('stops waiting, and selects nothing afterwards, once told to stop', async () => {
    const listed: string[] = [];
    const { reveal, shown } = setup(listed);
    const stop = new AbortController();
    const waiting = reveal.wait('imported:a', stop.signal);
    stop.abort();
    listed.push('imported:a');
    reveal.listed();
    expect(await waiting).toBeNull();
    expect(shown).toEqual([]);
  });

  it('leaves no listener on the signal once the wait ends', async () => {
    for (const end of ['listed', 'timeout', 'another'] as const) {
      const listed: string[] = [];
      const { reveal } = setup(listed);
      const stop = new AbortController();
      const added = vi.spyOn(stop.signal, 'addEventListener');
      const removed = vi.spyOn(stop.signal, 'removeEventListener');
      const waiting = reveal.wait('imported:a', stop.signal);
      if (end === 'listed') {
        listed.push('imported:a');
        reveal.listed();
      } else if (end === 'timeout') {
        vi.advanceTimersByTime(REVEAL_WAIT_MS);
      } else {
        void reveal.wait('imported:b');
      }
      await waiting;
      expect(removed.mock.calls, end).toEqual(added.mock.calls.map((call) => call.slice(0, 2)));
    }
  });

  it('does not wait at all when told to stop already', async () => {
    const stop = new AbortController();
    stop.abort();
    const { reveal, shown } = setup(['imported:a']);
    expect(await reveal.wait('imported:a', stop.signal)).toBeNull();
    expect(shown).toEqual([]);
  });

  it('keeps waiting for a replay when a wait already stopped comes after it', async () => {
    const listed: string[] = [];
    const { reveal, shown } = setup(listed);
    const second = reveal.wait('imported:b', new AbortController().signal);
    const closed = new AbortController();
    closed.abort();
    expect(await reveal.wait('imported:a', closed.signal)).toBeNull();
    listed.push('imported:b');
    reveal.listed();
    expect(await second).toBe('imported:b');
    expect(shown).toEqual(['imported:b']);
  });

  it('stops waiting for one replay when another is waited for', async () => {
    const listed: string[] = [];
    const { reveal } = setup(listed);
    const first = reveal.wait('imported:a');
    const second = reveal.wait('imported:b');
    expect(await first).toBeNull();
    listed.push('imported:b');
    reveal.listed();
    expect(await second).toBe('imported:b');
  });
});

describe('asking for leaderboards as the selection moves', () => {
  interface Setup {
    answer?: (md5: string) => Promise<LeaderboardState>;
    /** What is held (no request needed) by MD5. */
    held?: Record<string, LeaderboardState>;
  }
  function setup({ answer = async () => NOT_ON_WEBSITE, held = {} }: Setup = {}) {
    vi.useFakeTimers();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    const asked: string[] = [];
    const settled: string[] = [];
    const loads = new LeaderboardLoads({
      fetch: (md5) => {
        asked.push(md5);
        return answer(md5);
      },
      peek: async (md5) => held[md5] ?? null,
      onSettled: (md5) => settled.push(md5),
    });
    return { loads, asked, settled };
  }
  const NOT_ON_WEBSITE: LeaderboardState = { kind: 'notOnWebsite' };
  const READY: LeaderboardState = { kind: 'ready', beatmap: beatmap('ranked'), board: BOARD };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks for nothing by itself unless told to', async () => {
    const { loads, asked } = setup();
    loads.select('a', false);
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 10);
    expect(asked).toEqual([]);
    expect(loads.state('a')).toBeUndefined();
    expect(loads.checking('a')).toBe(false);
  });

  it('asks when it is told to load, and keeps the answer', async () => {
    const { loads, asked } = setup();
    loads.select('a', false);
    loads.reload('a');
    expect(loads.state('a')).toEqual({ kind: 'loading' });
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['a']);
    expect(loads.state('a')).toEqual(NOT_ON_WEBSITE);
  });

  it('shows what is held at once, without asking, also when it asks by itself', async () => {
    for (const auto of [false, true]) {
      const { loads, asked, settled } = setup({ held: { a: READY } });
      loads.select('a', auto);
      expect(loads.checking('a')).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(loads.state('a')).toEqual(READY);
      expect(settled).toEqual(['a']);
      await vi.advanceTimersByTimeAsync(SETTLE_MS * 3);
      expect(asked).toEqual([]);
    }
  });

  it('does not let a late look at what is held replace a load that started meanwhile', async () => {
    let finish: (state: LeaderboardState | null) => void = () => {};
    vi.useFakeTimers();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    const loads = new LeaderboardLoads({
      fetch: async () => NOT_ON_WEBSITE,
      peek: () => new Promise((resolve) => (finish = resolve)),
      onSettled: () => {},
    });
    loads.select('a', false);
    loads.reload('a');
    finish(READY);
    await vi.advanceTimersByTimeAsync(0);
    expect(loads.state('a')).toEqual(NOT_ON_WEBSITE);
  });

  it('with auto-load asks only for the difficulty the selection rests on', async () => {
    const { loads, asked } = setup();
    // Holding the arrow key: a new difficulty every 50 ms.
    for (const md5 of ['a', 'b', 'c', 'd']) {
      loads.select(md5, true);
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(asked).toEqual(['d']);
    expect(loads.state('d')).toEqual(NOT_ON_WEBSITE);
    // Back on it later: the answer is kept, nothing is asked again.
    loads.select('d', true);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(asked).toEqual(['d']);
  });

  it('asks for nothing once the tab is no longer shown', async () => {
    const { loads, asked } = setup();
    loads.select('a', true);
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    loads.cancel();
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 3);
    expect(asked).toEqual([]);
  });

  it('keeps a refusal for too many requests only briefly', async () => {
    const limited = new IpcCallError('API_RATE_LIMITED', 'Too many.');
    const other = new IpcCallError('API_UNREACHABLE', 'Offline.');
    const { loads, asked } = setup({
      answer: async (md5) => {
        throw md5 === 'a' ? limited : other;
      },
    });
    loads.reload('a');
    loads.reload('b');
    await vi.advanceTimersByTimeAsync(0);
    expect(loads.state('a')?.kind).toBe('failed');
    vi.advanceTimersByTime(RATE_LIMITED_KEEP_MS);
    expect(loads.state('a')).toBeUndefined();
    // Another failure is kept until Retry.
    expect(loads.state('b')?.kind).toBe('failed');
    loads.select('a', true);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(asked).toEqual(['a', 'b', 'a']);
  });
});

describe('peekLeaderboard', () => {
  it('asks the caches only, and tells nothing from a beatmap or board that is not kept', async () => {
    let calls = stubBridge({ 'osuApi.cachedBeatmap': null });
    expect(await peekLeaderboard(MD5)).toBeNull();
    expect(calls).toEqual([{ channel: 'osuApi.cachedBeatmap', request: { md5: MD5 } }]);
    calls = stubBridge({
      'osuApi.cachedBeatmap': beatmap('ranked'),
      'osuApi.cachedLeaderboard': null,
    });
    expect(await peekLeaderboard(MD5)).toBeNull();
    expect(calls.map((call) => call.channel)).toEqual([
      'osuApi.cachedBeatmap',
      'osuApi.cachedLeaderboard',
    ]);
    calls = stubBridge({
      'osuApi.cachedBeatmap': beatmap('ranked'),
      'osuApi.cachedLeaderboard': BOARD,
    });
    expect(await peekLeaderboard(MD5)).toEqual({
      kind: 'ready',
      beatmap: beatmap('ranked'),
      board: BOARD,
    });
    expect(calls[1]).toEqual({
      channel: 'osuApi.cachedLeaderboard',
      request: { beatmapId: 11, mods: [], limit: LEADERBOARD_SIZE },
    });
  });

  it('knows a beatmap without a leaderboard from the kept beatmap alone', async () => {
    const calls = stubBridge({ 'osuApi.cachedBeatmap': beatmap('graveyard') });
    expect(await peekLeaderboard(MD5)).toEqual({ kind: 'unranked', beatmap: beatmap('graveyard') });
    expect(calls).toHaveLength(1);
  });
});
