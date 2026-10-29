import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OsuBeatmap, OsuScore } from '@ord/core';
import { CACHE_LIFETIMES } from '../../src/osu-api/cache.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { flush } from './fake-clock.ts';
import { fixture, setupClient } from './fake-website.ts';

const MD5 = '0123456789abcdef0123456789abcdef';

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
  playCount: 123456,
  passCount: 23456,
  favouriteCount: 4321,
  rankedDate: Date.UTC(2021, 2, 4, 5, 6, 7),
};

const LAZER_SCORE: OsuScore = {
  scoreId: 5000000001,
  legacyScoreId: null,
  user: { userId: 6000001, username: 'Fixture Player', countryCode: 'ZZ' },
  beatmapId: 9000001,
  mods: [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }],
  statistics: {
    great: 700,
    ok: 20,
    meh: 1,
    miss: 2,
    largeTickHit: 150,
    largeTickMiss: 0,
    smallTickHit: 0,
    smallTickMiss: 0,
    sliderTailHit: 90,
  },
  maxCombo: 790,
  accuracy: 0.9734,
  rank: 'SH',
  pp: 512.34,
  totalScore: 987654,
  legacyTotalScore: null,
  endedAt: Date.UTC(2024, 5, 7, 8, 9, 10),
  passed: true,
  hasReplay: true,
};

const STABLE_SCORE: OsuScore = {
  scoreId: 5000000002,
  legacyScoreId: 4000000002,
  user: { userId: 6000002, username: 'Second Fixture', countryCode: null },
  beatmapId: 9000001,
  // A stable score's replay carries Classic.
  mods: [{ acronym: 'HR' }, { acronym: 'CL' }],
  statistics: {
    great: 690,
    ok: 30,
    meh: 0,
    miss: 3,
    largeTickHit: 0,
    largeTickMiss: 0,
    smallTickHit: 0,
    smallTickMiss: 0,
    sliderTailHit: 0,
  },
  maxCombo: 640,
  accuracy: 0.9681,
  rank: 'A',
  pp: null,
  totalScore: 812345,
  legacyTotalScore: 45678901,
  endedAt: Date.UTC(2019, 0, 2, 3, 4, 5),
  passed: true,
  hasReplay: false,
};

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(() => removeTempRoot(root));

describe('beatmaps', () => {
  it('looks a difficulty up by MD5', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    expect(await client.beatmap(MD5)).toEqual(BEATMAP);
    expect(website.apiRequests()).toEqual([`GET /beatmaps/lookup?checksum=${MD5}`]);
  });

  it('answers null for a difficulty the website does not have, and remembers that', async () => {
    const { client, website } = setupClient(root);
    expect(await client.beatmap('f'.repeat(32))).toBeNull();
    expect(await client.beatmap('f'.repeat(32))).toBeNull();
    expect(website.apiRequests()).toHaveLength(1);
  });

  it('caches by state: 30 days when ranked, 7 days otherwise', async () => {
    const { client, website, clock } = setupClient(root);
    const pending = { ...fixture('beatmap-lookup'), status: 'pending' };
    website.on('GET /beatmaps/lookup', (url) => ({
      json: url.searchParams.get('checksum') === MD5 ? fixture('beatmap-lookup') : pending,
    }));
    const other = 'e'.repeat(32);
    await client.beatmap(MD5);
    await client.beatmap(other);
    clock.time += CACHE_LIFETIMES.beatmap;
    await client.beatmap(MD5);
    await client.beatmap(other);
    expect(website.apiRequests()).toEqual([
      `GET /beatmaps/lookup?checksum=${MD5}`,
      `GET /beatmaps/lookup?checksum=${other}`,
      `GET /beatmaps/lookup?checksum=${other}`,
    ]);
    clock.time += 23 * 24 * 3600_000;
    await client.beatmap(MD5);
    expect(website.apiRequests()).toHaveLength(4);
  });

  it('sends one request for the same question asked at the same time', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    const answers = await Promise.all([client.beatmap(MD5), client.beatmap(MD5.toUpperCase())]);
    expect(answers).toEqual([BEATMAP, BEATMAP]);
    expect(website.apiRequests()).toHaveLength(1);
  });
});

describe('leaderboards', () => {
  it('asks for osu!standard scores with the mod filter, and leaves other rulesets out', async () => {
    const { client, website, clock } = setupClient(root);
    website.on('GET /beatmaps/9000001/scores', { json: fixture('leaderboard') });
    const board = await client.leaderboard(9000001, ['HD', 'DT'], 50);
    expect(board).toEqual({
      beatmapId: 9000001,
      mods: ['HD', 'DT'],
      scores: [LAZER_SCORE, STABLE_SCORE],
      fetchedAt: clock.time,
    });
    expect(website.apiRequests()).toEqual([
      'GET /beatmaps/9000001/scores?mode=osu&limit=50&mods%5B%5D=HD&mods%5B%5D=DT',
    ]);
  });

  it('caches for an hour, whatever the order of the mods', async () => {
    const { client, website, clock } = setupClient(root);
    website.on('GET /beatmaps/9000001/scores', { json: fixture('leaderboard') });
    const first = await client.leaderboard(9000001, ['HD', 'DT'], 50);
    clock.time += 3600_000 - 1;
    const second = await client.leaderboard(9000001, ['DT', 'HD'], 50);
    expect(second).toEqual({ ...first, mods: ['DT', 'HD'] });
    expect(website.apiRequests()).toHaveLength(1);
    await client.leaderboard(9000001, [], 50);
    await client.leaderboard(9000001, ['HD', 'DT'], 10);
    expect(website.apiRequests()).toHaveLength(3);
    clock.time += 1;
    await client.leaderboard(9000001, ['HD', 'DT'], 50);
    expect(website.apiRequests()).toHaveLength(4);
  });

  it('keeps at most the limit asked for', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /beatmaps/9000001/scores', { json: fixture('leaderboard') });
    expect((await client.leaderboard(9000001, [], 1)).scores).toEqual([LAZER_SCORE]);
  });

  it('fails with NOT_FOUND for an unknown beatmap', async () => {
    const { client } = setupClient(root);
    await expect(client.leaderboard(1, [], 50)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('players', () => {
  it('reads a profile by id', async () => {
    const { client, website, clock } = setupClient(root);
    website.on('GET /users/6000001/osu', { json: fixture('user') });
    expect(await client.user({ userId: 6000001 })).toEqual({
      userId: 6000001,
      username: 'Fixture Player',
      countryCode: 'ZZ',
      globalRank: 12345,
      countryRank: 678,
      pp: 6543.21,
      accuracy: 0.98765,
      playCount: 54321,
      playTimeSeconds: 3600000,
      level: 101.64,
      badges: 2,
      monthlyPlayCounts: [
        { month: '2024-01', count: 40 },
        { month: '2024-02', count: 50 },
      ],
      hasAvatar: true,
      fetchedAt: clock.time,
    });
    expect(website.apiRequests()).toEqual(['GET /users/6000001/osu?key=id']);
  });

  it('reads a profile by name, and remembers it by id as well', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/Fixture%20Player/osu', { json: fixture('user') });
    const byName = await client.user({ username: 'Fixture Player' });
    expect(byName.userId).toBe(6000001);
    expect(await client.user({ username: 'fixture player' })).toEqual(byName);
    expect(await client.user({ userId: 6000001 })).toEqual(byName);
    expect(website.apiRequests()).toEqual(['GET /users/Fixture%20Player/osu?key=username']);
  });

  it('reads inactive players without ranks or a picture', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000003/osu', { json: fixture('user-inactive') });
    const user = await client.user({ userId: 6000003 });
    expect(user).toMatchObject({
      globalRank: null,
      countryRank: null,
      pp: 0,
      playTimeSeconds: 0,
      level: 1,
      badges: 0,
      monthlyPlayCounts: [],
      hasAvatar: false,
    });
    expect(await client.avatar(6000003)).toBeNull();
  });

  it('fails with NOT_FOUND for an unknown or restricted player', async () => {
    const { client } = setupClient(root);
    await expect(client.user({ userId: 1 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(client.user({ username: 'nobody' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('reads the best scores', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/scores/best', { json: fixture('user-best') });
    expect(await client.userBest(6000001, 100)).toEqual([LAZER_SCORE, STABLE_SCORE]);
    expect(website.apiRequests()).toEqual(['GET /users/6000001/scores/best?mode=osu&limit=100']);
  });
});

describe('profile pictures', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  it('fetches the picture from the website, without the token', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', { json: fixture('user') });
    website.on('GET https://a.ppy.sh/6000001?1700000000.png', {
      bytes: PNG,
      headers: { 'Content-Type': 'image/png' },
    });
    const image = await client.avatar(6000001);
    expect(image?.mime).toBe('image/png');
    expect([...new Uint8Array(image?.data ?? new ArrayBuffer(0))]).toEqual([...PNG]);
    const request = website.sent.find((sent) => sent.url.hostname === 'a.ppy.sh');
    expect(request?.headers.Authorization).toBeUndefined();
    // Cached for a week.
    await client.avatar(6000001);
    expect(website.sent.filter((sent) => sent.url.hostname === 'a.ppy.sh')).toHaveLength(1);
  });

  it('refuses pictures over 2 MB and of other types', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', { json: fixture('user') });
    const route = 'GET https://a.ppy.sh/6000001?1700000000.png';
    website.on(route, {
      bytes: new Uint8Array(2 * 1024 * 1024 + 1),
      headers: { 'Content-Type': 'image/png' },
    });
    await expect(client.avatar(6000001)).rejects.toMatchObject({ code: 'API_ERROR' });
    website.on(route, {
      bytes: PNG,
      headers: { 'Content-Type': 'image/png', 'Content-Length': String(3 * 1024 * 1024) },
    });
    await expect(client.avatar(6000001)).rejects.toMatchObject({ code: 'API_ERROR' });
    website.on(route, { bytes: PNG, headers: { 'Content-Type': 'image/svg+xml' } });
    await expect(client.avatar(6000001)).rejects.toMatchObject({ code: 'API_ERROR' });
  });

  it('leaves the status and the limit alone when the picture host fails', async () => {
    const { client, website, limiter } = setupClient(root);
    website.on('GET /users/6000001/osu', { json: fixture('user') });
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    const route = 'GET https://a.ppy.sh/6000001?1700000000.png';
    const states: string[] = [];
    client.onStatus((status) => states.push(status.state));
    website.on(route, () => {
      throw new TypeError('fetch failed');
    });
    await expect(client.avatar(6000001)).rejects.toMatchObject({ code: 'API_UNREACHABLE' });
    expect((await client.status()).state).toBe('connected');
    website.on(route, { status: 429, headers: { 'Retry-After': '3600' } });
    await expect(client.avatar(6000001)).rejects.toMatchObject({ code: 'API_RATE_LIMITED' });
    // No pause: an API request goes out at once.
    const before = limiter.sentLastMinute();
    expect(await client.beatmap(MD5)).not.toBeNull();
    expect(limiter.sentLastMinute()).toBe(before + 1);
    expect(states).not.toContain('unreachable');
    // Picture requests count towards the limit: token, profile, two pictures, beatmap.
    expect(limiter.sentLastMinute()).toBe(5);
  });

  it('does not fetch pictures from other hosts', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', {
      json: { ...fixture('user'), avatar_url: 'https://elsewhere.example/picture.png' },
    });
    expect(await client.avatar(6000001)).toBeNull();
    expect(website.sent.some((sent) => sent.url.hostname === 'elsewhere.example')).toBe(false);
  });
});

describe('scores and replays', () => {
  it('reads a score with the beatmap it came with, its ranked date from the lookup', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    expect(await client.score({ kind: 'score', id: 5000000001 })).toEqual({
      score: LAZER_SCORE,
      beatmap: BEATMAP,
    });
    expect(website.apiRequests()).toEqual([
      'GET /scores/5000000001',
      `GET /beatmaps/lookup?checksum=${MD5}`,
    ]);
    // Cached for a day; the lookup is the one `beatmap` answers from.
    await client.score({ kind: 'score', id: 5000000001 });
    expect(await client.beatmap(MD5)).toEqual(BEATMAP);
    expect(website.apiRequests()).toHaveLength(2);
  });

  it('keeps the beatmap that came with a score when the lookup has nothing', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    const { beatmap } = await client.score({ kind: 'score', id: 5000000001 });
    // The lookup answered 404: everything but the ranked date came with the score.
    expect(beatmap).toEqual({ ...BEATMAP, rankedDate: null });
    expect(website.apiRequests()).toHaveLength(2);
    // A 404 is an answer: the score is cached with it.
    await client.score({ kind: 'score', id: 5000000001 });
    expect(website.apiRequests()).toHaveLength(2);
  });

  it('does not cache a score whose beatmap lookup failed for now', async () => {
    const { client, website, logs } = setupClient(root);
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    let lookupDown = true;
    website.on('GET /beatmaps/lookup', () => {
      if (lookupDown) throw new TypeError('fetch failed');
      return { json: fixture('beatmap-lookup') };
    });
    const first = await client.score({ kind: 'score', id: 5000000001 });
    expect(first.beatmap).toEqual({ ...BEATMAP, rankedDate: null });
    expect(logs).toContain(
      'osu! API: the beatmap of a score could not be looked up (API_UNREACHABLE).',
    );
    lookupDown = false;
    // Asked again, the score is fetched again and now gets its ranked date; then it is cached.
    const second = await client.score({ kind: 'score', id: 5000000001 });
    expect(second.beatmap).toEqual(BEATMAP);
    await client.score({ kind: 'score', id: 5000000001 });
    expect(website.apiRequests()).toEqual([
      'GET /scores/5000000001',
      `GET /beatmaps/lookup?checksum=${MD5}`,
      'GET /scores/5000000001',
      `GET /beatmaps/lookup?checksum=${MD5}`,
    ]);
  });

  it('does not cache a score whose beatmap lookup was refused for too many requests', async () => {
    const { client, website, clock } = setupClient(root);
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    let refuse = true;
    website.on('GET /beatmaps/lookup', () =>
      refuse
        ? { status: 429, json: { error: null }, headers: { 'retry-after': '2' } }
        : { json: fixture('beatmap-lookup') },
    );
    const first = await client.score({ kind: 'score', id: 5000000001 });
    expect(first.beatmap.rankedDate).toBeNull();
    refuse = false;
    await clock.advance(2000);
    const second = await client.score({ kind: 'score', id: 5000000001 });
    expect(second.beatmap).toEqual(BEATMAP);
    expect(website.apiRequests()).toHaveLength(4);
  });

  it('looks up no ranked date for a beatmap that has none', async () => {
    const { client, website } = setupClient(root);
    const json = fixture('score-lazer');
    (json.beatmap as Record<string, unknown>).status = 'graveyard';
    (json.beatmapset as Record<string, unknown>).status = 'graveyard';
    website.on('GET /scores/5000000001', { json });
    const { beatmap } = await client.score({ kind: 'score', id: 5000000001 });
    expect(beatmap).toEqual({ ...BEATMAP, status: 'graveyard', rankedDate: null });
    expect(website.apiRequests()).toEqual(['GET /scores/5000000001']);
  });

  it('reads a stable score by its old id, asking for the beatmap when it came incomplete', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /scores/osu/4000000002', { json: fixture('score-stable') });
    website.on('GET /beatmaps/9000001', { json: fixture('beatmap') });
    expect(await client.score({ kind: 'legacy', id: 4000000002 })).toEqual({
      score: STABLE_SCORE,
      beatmap: BEATMAP,
    });
    expect(website.apiRequests()).toEqual(['GET /scores/osu/4000000002', 'GET /beatmaps/9000001']);
  });

  it('fails with NOT_FOUND for an unknown score or one of another ruleset', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /scores/77', { json: { ...fixture('score-lazer'), id: 77, ruleset_id: 3 } });
    await expect(client.score({ kind: 'score', id: 77 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.score({ kind: 'score', id: 78 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('downloads a replay, at most one per 6.5 seconds', async () => {
    const { client, website, clock } = setupClient(root);
    const second = { ...fixture('score-lazer'), id: 5000000009 };
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    website.on('GET /scores/5000000009', { json: second });
    const times: number[] = [];
    for (const id of [5000000001, 5000000009]) {
      website.on(`GET /scores/${id}/download`, () => {
        times.push(clock.time);
        return { bytes: new Uint8Array([id % 256, 1, 2]) };
      });
    }
    const first = await client.downloadReplay({ kind: 'score', id: 5000000001 });
    expect([...first.data]).toEqual([5000000001 % 256, 1, 2]);
    expect(first.score).toEqual(LAZER_SCORE);
    const next = client.downloadReplay({ kind: 'score', id: 5000000009 });
    await clock.advance(6500);
    const later = await next;
    expect([...later.data]).toEqual([5000000009 % 256, 1, 2]);
    expect(later.score.scoreId).toBe(5000000009);
    expect(times).toEqual([times[0], (times[0] ?? 0) + 6500]);
    const download = website.sent.find((sent) => sent.url.pathname.endsWith('/download'));
    expect(download?.headers.Authorization).toMatch(/^Bearer /);
  });

  it('downloads a replay asked for again while it downloads only once', async () => {
    const { client, website, cache } = setupClient(root);
    // Both scores read and cached: every call is past the score and at the download.
    let scoresCached = 0;
    const set = cache.set.bind(cache);
    cache.set = async (...args) => {
      await set(...args);
      if (args[0] === 'score') scoresCached++;
    };
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    website.on('GET /scores/osu/4000000001', {
      json: { ...fixture('score-lazer'), legacy_score_id: 4000000001 },
    });
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    website.on('GET /scores/5000000001/download', async () => {
      await held;
      return { bytes: new Uint8Array([7, 8, 9]) };
    });
    const asked = [
      client.downloadReplay({ kind: 'score', id: 5000000001 }),
      client.downloadReplay({ kind: 'score', id: 5000000001 }),
      client.downloadReplay({ kind: 'legacy', id: 4000000001 }),
    ];
    while (scoresCached < 2) await new Promise((resolve) => setImmediate(resolve));
    await flush();
    release();
    for (const result of await Promise.all(asked)) expect([...result.data]).toEqual([7, 8, 9]);
    const downloads = website.apiRequests().filter((request) => request.endsWith('/download'));
    expect(downloads).toEqual(['GET /scores/5000000001/download']);
  });

  it('follows redirects within the website only, so the token stays there', async () => {
    const { client, website, clock } = setupClient(root);
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    website.on('GET /scores/5000000001/download', {
      status: 302,
      headers: { Location: '/replays/stored/5000000001.osr' },
    });
    website.on('GET https://osu.test/replays/stored/5000000001.osr', {
      bytes: new Uint8Array([4, 5, 6]),
    });
    const { data } = await client.downloadReplay({ kind: 'score', id: 5000000001 });
    expect([...data]).toEqual([4, 5, 6]);
    const stored = website.sent.find((sent) => sent.url.pathname.startsWith('/replays/'));
    expect(stored?.headers.Authorization).toMatch(/^Bearer /);

    // Another host: not followed, and the token is not sent there.
    website.on('GET /scores/5000000001/download', {
      status: 307,
      headers: { Location: 'https://elsewhere.example/5000000001.osr' },
    });
    clock.time += 10_000;
    await expect(client.downloadReplay({ kind: 'score', id: 5000000001 })).rejects.toMatchObject({
      code: 'API_ERROR',
    });
    expect(website.sent.some((sent) => sent.url.hostname === 'elsewhere.example')).toBe(false);
    expect(website.sent.every((sent) => sent.url.hostname === 'osu.test')).toBe(true);
  });

  it('asks fetch not to follow redirects of requests with the token', async () => {
    const { client, website } = setupClient(root);
    const redirects: (string | undefined)[] = [];
    website.on('GET /beatmaps/lookup', (_url, init) => {
      redirects.push(init.redirect);
      return { json: fixture('beatmap-lookup') };
    });
    await client.beatmap(MD5);
    expect(redirects).toEqual(['manual']);
  });

  it('fails with REPLAY_UNAVAILABLE when the website keeps no replay', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /scores/osu/4000000002', { json: fixture('score-stable') });
    website.on('GET /beatmaps/9000001', { json: fixture('beatmap') });
    await expect(client.downloadReplay({ kind: 'legacy', id: 4000000002 })).rejects.toMatchObject({
      code: 'REPLAY_UNAVAILABLE',
    });
    expect(website.apiRequests().some((request) => request.includes('download'))).toBe(false);
    // Listed with a replay, but gone when asked for.
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    await expect(client.downloadReplay({ kind: 'score', id: 5000000001 })).rejects.toMatchObject({
      code: 'REPLAY_UNAVAILABLE',
    });
  });
});
