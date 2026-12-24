import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcEventName, OsuBeatmap, OsuScore, OsuUser } from '@ord/core';
import { OrdError, dataPaths, openLibrary } from '@ord/server';
import type { LibraryService, OsuApiService } from '@ord/server';
import { makeZip } from '../../../test-support/archives.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { sampleOsuFile } from '../../../test-support/osu-file.ts';
import { createDispatcher } from '../src/ipc/dispatcher.ts';
import type { HandlerContext } from '../src/handlers/handlers.ts';
import { createOsuApiHandlers, downloadedReplayName } from '../src/handlers/osu-api-handlers.ts';

const OSU = sampleOsuFile({ version: 'Fixture Insane' });
const MD5 = createHash('md5').update(OSU).digest('hex');

const BEATMAP: OsuBeatmap = {
  beatmapId: 9000001,
  beatmapsetId: 8000001,
  md5: MD5,
  version: 'Fixture Insane',
  title: 'Placeholder Song',
  artist: 'Placeholder Artist',
  creator: 'Fixture Mapper',
  status: 'ranked',
  maxCombo: 812,
  playCount: 1,
  passCount: 1,
  favouriteCount: 1,
  rankedDate: null,
};

const SCORE: OsuScore = {
  scoreId: 5000000001,
  legacyScoreId: 4000000001,
  user: { userId: 6000001, username: 'Fixture Player', countryCode: 'ZZ', avatarUrl: null },
  beatmapId: 9000001,
  mods: [{ acronym: 'CL' }],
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
  maxCombo: 1,
  accuracy: 1,
  rank: 'X',
  pp: 1,
  totalScore: 1,
  legacyTotalScore: 1,
  endedAt: 0,
  passed: true,
  hasReplay: true,
};

let root: string;
let library: LibraryService;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-desktop-api-'));
  library = await openLibrary({
    paths: dataPaths(path.join(root, 'data')),
    builtinSkins: path.join(root, 'no-builtin-skins'),
    logger: { warn: () => {}, error: () => {} },
  });
});

afterEach(() => rm(root, { recursive: true, force: true }));

function setup(
  overrides: Partial<OsuApiService> = {},
  pictures: unknown[] = [],
  known: Partial<HandlerContext['knownPlayers']> = {},
) {
  const osuApi = {
    score: vi.fn(async () => ({ score: SCORE, beatmap: BEATMAP })),
    downloadReplay: vi.fn(async () => ({
      score: SCORE,
      data: osrFile({ beatmapMd5: MD5, playerName: 'Fixture Player' }),
    })),
    ...overrides,
  } as unknown as OsuApiService;
  const events: Array<[IpcEventName, unknown]> = [];
  const handlers = createOsuApiHandlers({
    osuApi,
    pictures: {
      download: async (urls, withinMs) => {
        pictures.push([urls, withinMs]);
        return urls.map(() => 'f'.repeat(64));
      },
    },
    knownPlayers: known as HandlerContext['knownPlayers'],
    library,
    emit: (event, payload) => {
      events.push([event, payload]);
    },
  });
  return { handlers, osuApi, events };
}

async function importBeatmapSet(): Promise<string> {
  const dir = path.join(root, 'in');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'Fixture Set.osz');
  await writeFile(
    file,
    makeZip([
      { name: 'map.osu', data: OSU },
      { name: 'audio.mp3', data: 'x' },
    ]),
  );
  const [result] = await library.importPaths([file]);
  if (!result?.ok) throw new Error('import failed');
  return result.id;
}

describe('osuApi.scoreLink', () => {
  it('parses the link and tells whether the beatmap is in the library', async () => {
    const { handlers, osuApi } = setup();
    const link = '  https://osu.ppy.sh/scores/osu/4000000001/ ';
    expect(await handlers['osuApi.scoreLink']({ link })).toEqual({
      link: { kind: 'legacy', id: 4000000001 },
      score: SCORE,
      beatmap: BEATMAP,
      libraryBeatmap: null,
    });
    expect(osuApi.score).toHaveBeenCalledWith({ kind: 'legacy', id: 4000000001 });
    const setId = await importBeatmapSet();
    const preview = await handlers['osuApi.scoreLink']({ link });
    expect(preview.libraryBeatmap).toEqual({ setId, md5: MD5 });
  });

  it('refuses text that is not a score link without asking the website', async () => {
    const { handlers, osuApi } = setup();
    const dispatch = createDispatcher(handlers as Parameters<typeof createDispatcher>[0]);
    expect(await dispatch('osuApi.scoreLink', { link: 'https://osu.ppy.sh/beatmaps/1' })).toEqual({
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'This is not a link to an osu! score.' },
    });
    expect(osuApi.score).not.toHaveBeenCalled();
  });

  it('cannot match a beatmap the website gives no MD5 for', async () => {
    await importBeatmapSet();
    const { handlers } = setup({
      score: vi.fn(async () => ({ score: SCORE, beatmap: { ...BEATMAP, md5: null } })),
    });
    const preview = await handlers['osuApi.scoreLink']({ link: 'osu.ppy.sh/scores/5000000001' });
    expect(preview.libraryBeatmap).toBeNull();
  });
});

describe('osuApi.downloadReplay', () => {
  it('imports the replay into the library as a download, and announces it', async () => {
    const { handlers, events, osuApi } = setup();
    const result = await handlers['osuApi.downloadReplay']({
      score: { kind: 'legacy', id: 4000000001 },
    });
    expect(result).toMatchObject({ ok: true, type: 'replay', change: 'added' });
    const [replay] = await library.listReplays(MD5);
    expect(replay).toMatchObject({
      fileName: downloadedReplayName(SCORE),
      playerName: 'Fixture Player',
      apiScoreId: 5000000001,
    });
    expect(events).toEqual([['library.changed', { kinds: ['replays'] }]]);
    expect(osuApi.score).toHaveBeenCalledTimes(1);
  });

  it('answers a score already downloaded from the library', async () => {
    const { handlers, osuApi, events } = setup();
    const first = await handlers['osuApi.downloadReplay']({
      score: { kind: 'score', id: 5000000001 },
    });
    // The download carries its score: the score is not asked for separately.
    expect(osuApi.score).not.toHaveBeenCalled();
    expect(first).toMatchObject({ ok: true, change: 'added' });
    const again = await handlers['osuApi.downloadReplay']({
      score: { kind: 'score', id: 5000000001 },
    });
    expect(again).toEqual({
      path: downloadedReplayName(SCORE),
      ok: true,
      type: 'replay',
      id: first.ok ? first.id : '',
      change: 'unchanged',
    });
    // By its old id too, once the score says which it is.
    const legacy = await handlers['osuApi.downloadReplay']({
      score: { kind: 'legacy', id: 4000000001 },
    });
    expect(legacy).toEqual(again);
    expect(osuApi.downloadReplay).toHaveBeenCalledTimes(1);
    expect(osuApi.score).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect(await library.listReplays()).toHaveLength(1);
  });

  it('passes the website errors on and imports nothing', async () => {
    const { handlers, events } = setup({
      downloadReplay: vi.fn(async () => {
        throw new OrdError('REPLAY_UNAVAILABLE', 'No replay.');
      }),
    });
    await expect(
      handlers['osuApi.downloadReplay']({ score: { kind: 'score', id: 1 } }),
    ).rejects.toMatchObject({ code: 'REPLAY_UNAVAILABLE' });
    expect(await library.listReplays()).toEqual([]);
    expect(events).toEqual([]);
  });

  it('answers a failed import without announcing anything', async () => {
    const { handlers, events } = setup({
      downloadReplay: vi.fn(async () => ({ score: SCORE, data: new Uint8Array(3) })),
    });
    const result = await handlers['osuApi.downloadReplay']({ score: { kind: 'score', id: 1 } });
    expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_REPLAY' } });
    expect(events).toEqual([]);
  });
});

describe('the players looked up before', () => {
  it('lists them and copies one from the cache, asking the website nothing', async () => {
    const list = vi.fn(async () => []);
    const copy = vi.fn(async () => ({
      user: {} as OsuUser,
      avatar: null,
      cover: null,
      badges: [],
      refused: 0,
    }));
    const { handlers } = setup({}, [], { list, copy });
    expect(await handlers['osuApi.knownPlayers']({})).toEqual([]);
    await handlers['osuApi.copyPlayer']({ userId: 7, pictures: ['avatar'] });
    expect(copy).toHaveBeenCalledWith(7, ['avatar'], undefined);
    const kept = { user: {} as OsuUser, fetchedAt: 1, pictures: [] };
    await handlers['osuApi.knownPlayers']({ kept });
    expect(list).toHaveBeenLastCalledWith(kept);
    await handlers['osuApi.copyPlayer']({ userId: 7, pictures: [], kept });
    expect(copy).toHaveBeenLastCalledWith(7, [], kept);
  });
});

describe('the other osuApi channels', () => {
  it('pass their requests to the service', async () => {
    const calls: unknown[][] = [];
    const record =
      (name: string) =>
      async (...args: unknown[]) => {
        calls.push([name, ...args]);
        return name;
      };
    const service = Object.fromEntries(
      [
        'status',
        'connect',
        'test',
        'disconnect',
        'beatmap',
        'cachedBeatmap',
        'leaderboard',
        'cachedLeaderboard',
        'user',
        'userBest',
        'dropReads',
      ].map((name) => [name, record(name)]),
    );
    const pictures: unknown[] = [];
    const { handlers } = setup(service as Partial<OsuApiService>, pictures);
    const credentials = { clientId: 1, clientSecret: 'fixture' };
    await handlers['osuApi.status']({});
    await handlers['osuApi.connect'](credentials);
    await handlers['osuApi.test']({});
    await handlers['osuApi.disconnect']({});
    await handlers['osuApi.beatmap']({ md5: MD5 });
    await handlers['osuApi.beatmap']({ md5: MD5, allowExpired: true, withinMs: 9 });
    await handlers['osuApi.cachedBeatmap']({ md5: MD5 });
    await handlers['osuApi.leaderboard']({ beatmapId: 2, mods: ['HD'], limit: 50 });
    await handlers['osuApi.leaderboard']({
      beatmapId: 2,
      mods: [],
      limit: 50,
      allowExpired: true,
    });
    await handlers['osuApi.cachedLeaderboard']({ beatmapId: 2, mods: ['HD'], limit: 50 });
    await handlers['osuApi.user']({ userId: 3 });
    await handlers['osuApi.user']({ username: 'Made Up', allowExpired: true, withinMs: 9 });
    await handlers['osuApi.user']({ userId: 3, refresh: true });
    await handlers['osuApi.userBest']({ userId: 3, limit: 10 });
    await handlers['osuApi.userBest']({ userId: 3, limit: 10, allowExpired: true });
    await handlers['osuApi.user']({ userId: 3, group: 'update' });
    await handlers['osuApi.dropReads']({ group: 'update' });
    expect(await handlers['osuApi.pictures']({ urls: ['https://a.ppy.sh/3'] })).toEqual([
      'f'.repeat(64),
    ]);
    await handlers['osuApi.pictures']({ urls: [], withinMs: 9 });
    expect(calls).toEqual([
      ['status'],
      ['connect', credentials],
      ['test'],
      ['disconnect'],
      ['beatmap', MD5, {}],
      ['beatmap', MD5, { allowExpired: true, withinMs: 9 }],
      ['cachedBeatmap', MD5],
      ['leaderboard', 2, ['HD'], 50, {}],
      ['leaderboard', 2, [], 50, { allowExpired: true }],
      ['cachedLeaderboard', 2, ['HD'], 50],
      ['user', { userId: 3 }, {}],
      ['user', { username: 'Made Up' }, { allowExpired: true, withinMs: 9 }],
      ['user', { userId: 3 }, { refresh: true }],
      ['userBest', 3, 10, {}],
      ['userBest', 3, 10, { allowExpired: true }],
      ['user', { userId: 3 }, { group: 'update' }],
      ['dropReads', 'update'],
    ]);
    // The pictures are the store's, not the API's.
    expect(pictures).toEqual([
      [['https://a.ppy.sh/3'], undefined],
      [[], 9],
    ]);
  });
});
