/**
 * The library screen's online parts that are pure or only call the bridge: which API states
 * allow requests, how a difficulty's leaderboard is asked for (by MD5, then by beatmap id) and
 * what a beatmap the website does not rank gives, and the website's links. Beatmaps are
 * made up. Also the bounded wait for a downloaded replay to be listed.
 */
import type { OsuBeatmap, OsuLeaderboard } from '@ord/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isApiUsable } from '../src/shell/api-access.ts';
import {
  LEADERBOARD_SIZE,
  fetchLeaderboard,
  statusText,
  websiteUrl,
} from '../src/shell/leaderboard-tab.ts';
import { IpcCallError } from '../src/library/ipc.ts';
import { PendingReveal, REVEAL_WAIT_MS } from '../src/shell/library-online.ts';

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
            : { ok: true, value },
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
