/**
 * What the website tells of a library replay a thumbnail shows (its place on the leaderboard,
 * whether it is a top play, its player's picture): found on the beatmap's leaderboard by the
 * player's name, with as few questions as can be, and nothing at all without the API. The
 * players and scores are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEADERBOARD_SIZE, TOP_PLAYS_SIZE } from '@ord/core';
import type { IpcChannel, OsuScore } from '@ord/core';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { call } from '../src/ipc.ts';
import {
  isReplayScore,
  isTopPlay,
  loadReplayOnline,
  playerOnBoard,
} from '../src/thumbnail/replay-online.ts';
import { buildIndex } from '../src/library/library-index.ts';
import { librarySourceData } from '../src/thumbnail/source-data.ts';
import { replay as libraryReplay } from './library-fixtures.ts';

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));

const MD5 = 'f'.repeat(32);
const BEATMAP_ID = 4321;
const PICTURE = 'c'.repeat(64);
const AVATAR_URL = 'https://a.ppy.sh/4242?1700000000.png';

/** The replay: its counts and combo are those of `ownScore`. */
const REPLAY = libraryReplay({
  playerName: 'Sample Player',
  beatmapMd5: MD5,
  counts: { n300: 900, n100: 20, n50: 0, geki: 0, katu: 0, miss: 0 },
  maxCombo: 1200,
});

/** The replay's play as the website lists it. */
function ownScore(): OsuScore {
  const score = sampleScore(300, { beatmapId: BEATMAP_ID, username: 'sample player' });
  return { ...score, user: { ...score.user, avatarUrl: AVATAR_URL } };
}

/** Another player's score on the beatmap: another play (a shorter combo). */
function rival(index: number): OsuScore {
  const score = sampleScore(500 - index, {
    beatmapId: BEATMAP_ID,
    userId: 100 + index,
    username: `Fake Rival ${index}`,
  });
  return { ...score, maxCombo: 1000 - index };
}

type Answers = Partial<Record<IpcChannel, unknown>>;

/**
 * Answers `call` from `answers` (an Error is thrown; a function answers by the request); a
 * lookup of the beatmap kept answers nothing unless given. Returns the questions asked.
 */
function answer(answers: Answers): { channel: IpcChannel; request: unknown }[] {
  const asked: { channel: IpcChannel; request: unknown }[] = [];
  vi.mocked(call).mockImplementation((async (channel: IpcChannel, request: unknown) => {
    asked.push({ channel, request });
    const given = answers[channel];
    if (channel === 'osuApi.beatmap' && given === undefined) return null;
    const value = typeof given === 'function' ? given(request) : given;
    if (value === undefined || value instanceof Error) throw value ?? new Error(channel);
    return value;
  }) as typeof call);
  return asked;
}

const CONNECTED = { state: 'connected' };

beforeEach(() => vi.mocked(call).mockReset());
afterEach(() => vi.mocked(call).mockReset());

describe('a library replay on the website', () => {
  it('is the score of the same counts and combo', () => {
    expect(isReplayScore(ownScore(), REPLAY)).toBe(true);
    expect(isReplayScore({ ...ownScore(), maxCombo: 1199 }, REPLAY)).toBe(false);
    const statistics = { ...ownScore().statistics, miss: 1 };
    expect(isReplayScore({ ...ownScore(), statistics }, REPLAY)).toBe(false);
  });

  it('is found on the leaderboard by its player’s name, whatever its case', () => {
    const scores = [rival(1), rival(2), ownScore(), rival(3)];
    expect(playerOnBoard(scores, REPLAY)).toEqual({ score: scores[2], rank: 3 });
    expect(playerOnBoard(scores, { ...REPLAY, playerName: 'Nobody' })).toBeNull();
    expect(playerOnBoard(scores, { ...REPLAY, playerName: null })).toBeNull();
  });

  it('is a top play when the player’s best have it on that beatmap', () => {
    expect(isTopPlay([rival(1), ownScore()], BEATMAP_ID, REPLAY)).toBe(true);
    expect(isTopPlay([rival(1), ownScore()], BEATMAP_ID + 1, REPLAY)).toBe(false);
    expect(isTopPlay([rival(1)], BEATMAP_ID, REPLAY)).toBe(false);
  });

  it('takes its place and picture from the leaderboard, by the `.osu`’s id', async () => {
    const asked = answer({
      'osuApi.status': CONNECTED,
      'osuApi.leaderboard': { scores: [rival(1), ownScore(), rival(2)] },
      'osuApi.userBest': [ownScore()],
      'osuApi.pictures': [PICTURE],
    });
    expect(await loadReplayOnline(REPLAY, MD5, BEATMAP_ID)).toEqual({
      rank: 2,
      topPlay: true,
      avatarUrl: `ord://picture/${PICTURE}`,
    });
    // No lookup by MD5 (but of what was kept) nor by name: the `.osu` gave the id, and the row
    // gave the player.
    expect(asked).toEqual([
      { channel: 'osuApi.status', request: {} },
      { channel: 'osuApi.beatmap', request: { md5: MD5, cachedOnly: true } },
      {
        channel: 'osuApi.leaderboard',
        request: { beatmapId: BEATMAP_ID, mods: [], limit: LEADERBOARD_SIZE },
      },
      { channel: 'osuApi.userBest', request: { userId: 4242, limit: TOP_PLAYS_SIZE } },
      { channel: 'osuApi.pictures', request: { urls: [AVATAR_URL] } },
    ]);
  });

  it('asks for no best scores when first on the beatmap, which the status says', async () => {
    const asked = answer({
      'osuApi.status': CONNECTED,
      'osuApi.beatmap': (request: { cachedOnly?: boolean }) =>
        request.cachedOnly === true ? null : { beatmapId: BEATMAP_ID, status: 'ranked' },
      'osuApi.leaderboard': { scores: [ownScore(), rival(1)] },
      'osuApi.pictures': [PICTURE],
    });
    expect(await loadReplayOnline(REPLAY, MD5, null)).toMatchObject({ rank: 1, topPlay: null });
    // Without an id in the `.osu` nor a kept lookup, the difficulty is looked up by its MD5.
    expect(asked.map((question) => question.channel)).toEqual([
      'osuApi.status',
      'osuApi.beatmap',
      'osuApi.beatmap',
      'osuApi.leaderboard',
      'osuApi.pictures',
    ]);
    expect(asked[2]!.request).toEqual({ md5: MD5 });
  });

  it('asks no leaderboard of a difficulty a kept lookup says has none', async () => {
    const asked = answer({
      'osuApi.status': CONNECTED,
      'osuApi.beatmap': { beatmapId: BEATMAP_ID + 1, status: 'graveyard' },
      'osuApi.user': { ...ownScore().user },
      'osuApi.userBest': [],
      'osuApi.pictures': [PICTURE],
    });
    expect(await loadReplayOnline(REPLAY, MD5, BEATMAP_ID)).toMatchObject({ rank: null });
    const channels = asked.map((question) => question.channel);
    expect(channels).not.toContain('osuApi.leaderboard');
    // Only the kept lookup: nothing sent for it.
    expect(asked.filter((question) => question.channel === 'osuApi.beatmap')).toEqual([
      { channel: 'osuApi.beatmap', request: { md5: MD5, cachedOnly: true } },
    ]);
    // A ranked one kept: its leaderboard, by the kept id.
    const ranked = answer({
      'osuApi.status': CONNECTED,
      'osuApi.beatmap': { beatmapId: BEATMAP_ID, status: 'ranked' },
      'osuApi.leaderboard': { scores: [ownScore()] },
      'osuApi.pictures': [PICTURE],
    });
    expect(await loadReplayOnline(REPLAY, MD5, null)).toMatchObject({ rank: 1 });
    expect(ranked.filter((question) => question.channel === 'osuApi.beatmap')).toHaveLength(1);
  });

  it('has no place when the player’s listed score is another play of theirs', async () => {
    answer({
      'osuApi.status': CONNECTED,
      'osuApi.leaderboard': { scores: [{ ...ownScore(), maxCombo: 1100 }] },
      'osuApi.userBest': [],
      'osuApi.pictures': [PICTURE],
    });
    expect(await loadReplayOnline(REPLAY, MD5, BEATMAP_ID)).toEqual({
      rank: null,
      topPlay: false,
      avatarUrl: `ord://picture/${PICTURE}`,
    });
  });

  it('looks its player up by name only when they are not on the leaderboard', async () => {
    const user = { ...ownScore().user, globalRank: 1 };
    const asked = answer({
      'osuApi.status': CONNECTED,
      // A beatmap without a leaderboard: the player and their best are still asked for.
      'osuApi.leaderboard': new Error('not ranked'),
      'osuApi.user': user,
      'osuApi.userBest': [],
      'osuApi.pictures': [null],
    });
    expect(await loadReplayOnline(REPLAY, MD5, BEATMAP_ID)).toEqual({
      rank: null,
      topPlay: false,
      avatarUrl: null,
    });
    // As the playback of the replay asks for them: one answer for both.
    expect(asked.find((question) => question.channel === 'osuApi.user')?.request).toEqual({
      username: 'Sample Player',
    });
  });

  it('asks nothing without the API, for Auto, or for a replay without a name', async () => {
    const offline = answer({ 'osuApi.status': { state: 'notConfigured' } });
    expect(await loadReplayOnline(REPLAY, MD5, BEATMAP_ID)).toEqual({
      rank: null,
      topPlay: null,
      avatarUrl: null,
    });
    expect(offline.map((question) => question.channel)).toEqual(['osuApi.status']);
    const unnamed = answer({ 'osuApi.status': CONNECTED });
    await loadReplayOnline({ ...REPLAY, playerName: 'Auto' }, MD5, BEATMAP_ID);
    await loadReplayOnline({ ...REPLAY, playerName: ' ' }, MD5, BEATMAP_ID);
    expect(unnamed).toEqual([]);
  });

  it('is nothing when a question fails', async () => {
    answer({
      'osuApi.status': CONNECTED,
      'osuApi.beatmap': (request: { cachedOnly?: boolean }) => {
        if (request.cachedOnly === true) return null;
        throw new Error('offline');
      },
    });
    expect(await loadReplayOnline(REPLAY, MD5, null)).toEqual({
      rank: null,
      topPlay: null,
      avatarUrl: null,
    });
  });

  it('gives the thumbnail its rank, status and picture', () => {
    const index = buildIndex([], [REPLAY]);
    const source = { kind: 'replay', replayId: REPLAY.id } as const;
    const online = { rank: 1, topPlay: null, avatarUrl: `ord://picture/${PICTURE}` };
    const data = librarySourceData(index, source, 'Skin', null, online);
    expect(data?.facts.values.rank).toBe('1');
    expect(data?.facts.status).toMatchObject({ rank: 1, topPlay: null });
    expect(data?.avatarUrl).toBe(`ord://picture/${PICTURE}`);
    const without = librarySourceData(index, source, 'Skin', null);
    expect(without?.facts.values.rank).toBe('');
    expect(without?.avatarUrl).toBeNull();
  });
});
