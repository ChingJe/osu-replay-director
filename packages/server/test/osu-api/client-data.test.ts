import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OsuApiAnswer, OsuBeatmap, OsuScore } from '@ord/core';
import { CACHE_LIFETIMES } from '../../src/osu-api/cache.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { flush } from './fake-clock.ts';
import { fixture, setupClient as setup } from './fake-website.ts';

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
  user: {
    userId: 6000001,
    username: 'Fixture Player',
    countryCode: 'ZZ',
    avatarUrl: 'https://a.ppy.sh/6000001?1700000000.png',
  },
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

/** A score the website sent with its beatmap (the score endpoints do). */
const LAZER_SCORE_WITH_BEATMAP: OsuScore = {
  ...LAZER_SCORE,
  beatmap: { title: BEATMAP.title, version: BEATMAP.version, coverUrl: null },
};

const STABLE_SCORE: OsuScore = {
  scoreId: 5000000002,
  legacyScoreId: 4000000002,
  // The website's stand-in picture is no picture of the player's.
  user: { userId: 6000002, username: 'Second Fixture', countryCode: null, avatarUrl: null },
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

/** `setup`, with a client whose reads give their values alone: when and how is not looked at here. */
function setupClient(folder: string) {
  const { client, ...rest } = setup(folder);
  const valueAlone = async <T>(answer: Promise<OsuApiAnswer<T>>): Promise<T> =>
    (await answer).value;
  const reads = {
    beatmap: (md5: string) => valueAlone(client.beatmap(md5)),
    leaderboard: (...asked: [number, readonly string[], number]) =>
      valueAlone(client.leaderboard(...asked)),
    user: (who: Parameters<typeof client.user>[0]) => valueAlone(client.user(who)),
    userBest: (userId: number, limit: number) => valueAlone(client.userBest(userId, limit)),
    cachedBeatmap: (md5: string) => client.cachedBeatmap(md5),
    cachedLeaderboard: (...asked: [number, readonly string[], number]) =>
      client.cachedLeaderboard(...asked),
    score: (link: Parameters<typeof client.score>[0]) => client.score(link),
    downloadReplay: (link: Parameters<typeof client.score>[0]) => client.downloadReplay(link),
  };
  return { ...rest, client: reads };
}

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

  it('answers only what was kept when asked so, sending nothing', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    expect(await client.cachedBeatmap(MD5)).toBeNull();
    expect(website.sent).toEqual([]);
    await client.beatmap(MD5);
    const sent = website.sent.length;
    expect(await client.cachedBeatmap(MD5)).toEqual(BEATMAP);
    expect(website.sent).toHaveLength(sent);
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

  it('gives what was kept without sending a request, in any order of the mods', async () => {
    const { client, website, clock } = setupClient(root);
    website.on('GET /beatmaps/9000001/scores', { json: fixture('leaderboard') });
    expect(await client.cachedLeaderboard(9000001, ['HD', 'DT'], 50)).toBeNull();
    const board = await client.leaderboard(9000001, ['HD', 'DT'], 50);
    expect(await client.cachedLeaderboard(9000001, ['DT', 'HD'], 50)).toEqual({
      ...board,
      mods: ['DT', 'HD'],
    });
    // Another question has no kept answer, and a stale one counts as none.
    expect(await client.cachedLeaderboard(9000001, [], 50)).toBeNull();
    expect(await client.cachedLeaderboard(9000001, ['HD', 'DT'], 10)).toBeNull();
    clock.time += 3600_000;
    expect(await client.cachedLeaderboard(9000001, ['HD', 'DT'], 50)).toBeNull();
    expect(website.apiRequests()).toHaveLength(1);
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

describe('the order of the mods of a score', () => {
  /** The leaderboard's JSON with the first score's mods in the order the website may give them. */
  function board(): Record<string, unknown> {
    const json = fixture('leaderboard') as { scores: { mods: unknown[] }[] };
    json.scores[0]!.mods = [
      { acronym: 'HR' },
      { acronym: 'DT', settings: { speed_change: 1.3 } },
      { acronym: 'HD' },
    ];
    return json;
  }

  it('writes them in the order of the game, with their settings', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /beatmaps/9000001/scores', { json: board() });
    const { scores } = await client.leaderboard(9000001, [], 50);
    expect(scores[0]!.mods).toEqual([
      { acronym: 'HD' },
      { acronym: 'HR' },
      { acronym: 'DT', settings: { speed_change: 1.3 } },
    ]);
  });

  it('keeps Classic of a stable score after the others', async () => {
    const { client, website } = setupClient(root);
    const json = board() as { scores: { legacy_score_id: number | null }[] };
    json.scores[0]!.legacy_score_id = 4000000009;
    website.on('GET /beatmaps/9000001/scores', { json });
    const { scores } = await client.leaderboard(9000001, [], 50);
    expect(scores[0]!.mods.map((mod) => mod.acronym)).toEqual(['HD', 'HR', 'DT', 'CL']);
  });
});

describe('players', () => {
  it('reads a layout preset by id', async () => {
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
      badgeList: [],
      coverUrl: null,
      countryName: null,
      monthlyPlayCounts: [
        { month: '2024-01', count: 40 },
        { month: '2024-02', count: 50 },
      ],
      avatarUrl: 'https://a.ppy.sh/6000001?1700000000.png',
      fetchedAt: clock.time,
    });
    expect(website.apiRequests()).toEqual(['GET /users/6000001/osu?key=id']);
  });

  it('reads a layout preset by name, and remembers it by id as well', async () => {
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
      avatarUrl: null,
    });
  });

  it('reads a profile without pp or accuracy as having none, not as a zero', async () => {
    const { client, website } = setupClient(root);
    const quiet = fixture('user-inactive') as { statistics: Record<string, unknown> };
    const { pp: _pp, hit_accuracy: _accuracy, ...statistics } = quiet.statistics;
    website.on('GET /users/6000003/osu', { json: { ...quiet, statistics } });
    const user = await client.user({ userId: 6000003 });
    expect(user.pp).toBeNull();
    expect(user.accuracy).toBeNull();
    // One the website gave as 0 is a 0.
    website.on('GET /users/6000004/osu', {
      json: { ...quiet, id: 6000004, statistics: { ...statistics, pp: 0, hit_accuracy: 0 } },
    });
    const zero = await client.user({ userId: 6000004 });
    expect(zero.pp).toBe(0);
    expect(zero.accuracy).toBe(0);
  });

  it('keeps no picture address of another host than the image host', async () => {
    const { client, website } = setupClient(root);
    for (const [id, address] of [
      [6000004, 'https://elsewhere.example/picture.png'],
      [6000005, 'http://a.ppy.sh/6000005.png'],
      [6000006, 'https://a.ppy.sh.example/6000006.png'],
      [6000007, 'https://user@a.ppy.sh/6000007.png'],
      [6000008, 'https://a.ppy.sh:8443/6000008.png'],
    ] as const) {
      website.on(`GET /users/${id}/osu`, { json: { ...fixture('user'), id, avatar_url: address } });
      expect((await client.user({ userId: id })).avatarUrl, address).toBeNull();
    }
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

/** The answer of a profile with a cover, a country name and badges, as the API documents them. */
function extendedUser(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...fixture('user'),
    country: { code: 'ZZ', name: 'Placeholderland' },
    cover: {
      custom_url: 'https://assets.ppy.sh/user-profile-covers/6000001/fixture.jpeg',
      url: 'https://assets.ppy.sh/user-profile-covers/6000001/fixture.jpeg',
      id: null,
    },
    badges: [
      {
        awarded_at: '2023-01-02T03:04:05+00:00',
        description: 'First made-up badge',
        'image@2x_url': 'https://assets.ppy.sh/profile-badges/first@2x.png',
        image_url: 'https://assets.ppy.sh/profile-badges/first.png',
        url: '',
      },
      {
        description: 'Second made-up badge',
        image_url: 'https://assets.ppy.sh/profile-badges/second.png',
      },
    ],
    ...extra,
  };
}

describe('the cover, country and badges of a profile', () => {
  it('reads the cover, the country by name and the badges with the larger picture first', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', { json: extendedUser() });
    expect(await client.user({ userId: 6000001 })).toMatchObject({
      coverUrl: 'https://assets.ppy.sh/user-profile-covers/6000001/fixture.jpeg',
      countryName: 'Placeholderland',
      badges: 2,
      badgeList: [
        {
          imageUrl: 'https://assets.ppy.sh/profile-badges/first@2x.png',
          description: 'First made-up badge',
        },
        {
          imageUrl: 'https://assets.ppy.sh/profile-badges/second.png',
          description: 'Second made-up badge',
        },
      ],
    });
  });

  it('reads a preset cover, and no cover that is not on the image host', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', {
      json: extendedUser({
        cover: {
          custom_url: null,
          url: 'https://assets.ppy.sh/user-cover-presets/4/fixture.jpeg',
          id: '4',
        },
      }),
    });
    expect((await client.user({ userId: 6000001 })).coverUrl).toBe(
      'https://assets.ppy.sh/user-cover-presets/4/fixture.jpeg',
    );
    for (const [id, cover] of [
      [6000011, { url: 'https://elsewhere.example/cover.jpeg' }],
      [6000012, { url: 'https://a.ppy.sh/6000012.png' }],
      [6000013, { url: 'https://assets.ppy.sh/profile-badges/not-a-cover.png' }],
      [6000014, { url: 7 }],
      [6000015, null],
      [6000016, 'https://assets.ppy.sh/user-cover-presets/4/fixture.jpeg'],
    ] as const) {
      website.on(`GET /users/${id}/osu`, { json: { ...extendedUser({ cover }), id } });
      expect((await client.user({ userId: id })).coverUrl, JSON.stringify(cover)).toBeNull();
    }
  });

  it('keeps the first eight badges of any number, counts them all, and skips those with no website picture', async () => {
    const { client, website } = setupClient(root);
    const badge = (n: number) => ({
      description: `Badge ${n}`,
      image_url: `https://assets.ppy.sh/profile-badges/b${n}.png`,
    });
    const badges = [
      ...Array.from({ length: 3 }, (_, n) => badge(n)),
      { description: 'elsewhere', image_url: 'https://elsewhere.example/b.png' },
      { description: 'no picture' },
      'not an object',
      ...Array.from({ length: 10 }, (_, n) => badge(n + 3)),
    ];
    website.on('GET /users/6000001/osu', { json: extendedUser({ badges }) });
    const user = await client.user({ userId: 6000001 });
    expect(user.badges).toBe(badges.length);
    expect(user.badgeList.map((entry) => entry.description)).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7].map((n) => `Badge ${n}`),
    );
  });

  it('keeps the first 256 characters of a very long description', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', {
      json: extendedUser({
        badges: [
          {
            image_url: 'https://assets.ppy.sh/profile-badges/long.png',
            description: 'x'.repeat(1000),
          },
        ],
      }),
    });
    const [badge] = (await client.user({ userId: 6000001 })).badgeList;
    expect(badge!.description).toBe('x'.repeat(256));
  });

  it('does not cut a character that takes two units in half', async () => {
    const { client, website } = setupClient(root);
    // 255 letters and an emoji (two units): the 256th unit would be half of it.
    const description = `${'x'.repeat(255)}\u{1F600}tail`;
    website.on('GET /users/6000001/osu', {
      json: extendedUser({
        badges: [{ image_url: 'https://assets.ppy.sh/profile-badges/e.png', description }],
        country: { code: 'ZZ', name: `${'c'.repeat(63)}\u{1F600}` },
      }),
    });
    const user = await client.user({ userId: 6000001 });
    expect(user.badgeList[0]!.description).toBe('x'.repeat(255));
    expect(user.countryName).toBe('c'.repeat(63));
    // A pair that fits whole is kept.
    website.on('GET /users/6000002/osu', {
      json: {
        ...extendedUser({ country: { code: 'ZZ', name: `${'c'.repeat(62)}\u{1F600}` } }),
        id: 6000002,
      },
    });
    expect((await client.user({ userId: 6000002 })).countryName).toBe(`${'c'.repeat(62)}\u{1F600}`);
  });

  it('writes a badge without a description as an empty one', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', {
      json: extendedUser({
        badges: [{ image_url: 'https://assets.ppy.sh/profile-badges/plain.png', description: 7 }],
      }),
    });
    expect((await client.user({ userId: 6000001 })).badgeList).toEqual([
      { imageUrl: 'https://assets.ppy.sh/profile-badges/plain.png', description: '' },
    ]);
  });

  it('keeps the first 64 characters of a very long country name', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/osu', {
      json: extendedUser({ country: { code: 'ZZ', name: 'c'.repeat(300) } }),
    });
    expect((await client.user({ userId: 6000001 })).countryName).toBe('c'.repeat(64));
  });

  it('has no country name when the answer gives none or an empty one', async () => {
    const { client, website } = setupClient(root);
    for (const [id, country] of [
      [6000021, undefined],
      [6000022, { code: 'ZZ' }],
      [6000023, { code: 'ZZ', name: '' }],
      [6000024, { code: 'ZZ', name: 5 }],
      [6000025, 'Placeholderland'],
    ] as const) {
      website.on(`GET /users/${id}/osu`, { json: { ...extendedUser({ country }), id } });
      expect((await client.user({ userId: id })).countryName, JSON.stringify(country)).toBeNull();
    }
  });
});

describe('the beatmap of a best score', () => {
  const withSet = (entries: Record<string, unknown>[]): unknown[] =>
    (fixture('user-best') as unknown as Record<string, unknown>[]).map((score, i) => ({
      ...score,
      ...entries[i],
    }));

  it('is the title, difficulty and card cover the website sends with the score', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/scores/best', {
      json: withSet([
        {
          beatmapset: {
            title: 'Placeholder Song',
            covers: { card: 'https://assets.ppy.sh/beatmaps/8000001/covers/card.jpg?1700000000' },
          },
        },
      ]),
    });
    const [first, second] = await client.userBest(6000001, 100);
    expect(first!.beatmap).toEqual({
      title: 'Placeholder Song',
      version: 'Fixture Insane',
      coverUrl: 'https://assets.ppy.sh/beatmaps/8000001/covers/card.jpg?1700000000',
    });
    // The second score has no set: no beatmap.
    expect(second).not.toHaveProperty('beatmap');
  });

  it('keeps the first 256 characters of a very long title or difficulty name', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /users/6000001/scores/best', {
      json: withSet([{ beatmapset: { title: 't'.repeat(900), covers: {} } }]),
    });
    const scores = (await client.userBest(6000001, 77)).slice(0, 1);
    expect(scores[0]!.beatmap!.title).toBe('t'.repeat(256));
  });

  it('has no cover when the website names none or another host, and no beatmap without a title', async () => {
    const { client, website } = setupClient(root);
    const answer = (set: unknown) => ({ json: withSet([{ beatmapset: set }]) });
    for (const [index, [set, expected]] of [
      [
        { title: 'T', covers: {} },
        { title: 'T', coverUrl: null },
      ],
      [{ title: 'T' }, { title: 'T', coverUrl: null }],
      [
        { title: 'T', covers: { card: 'https://elsewhere.example/c.jpg' } },
        { title: 'T', coverUrl: null },
      ],
      [
        { title: 'T', covers: { card: 'https://assets.ppy.sh/profile-badges/c.png' } },
        { title: 'T', coverUrl: null },
      ],
      [
        { title: 'T', covers: { card: 5 } },
        { title: 'T', coverUrl: null },
      ],
    ].entries()) {
      website.on('GET /users/6000001/scores/best', answer(set));
      // The limit differs each time: the answers are cached by it.
      const [first] = await client.userBest(6000001, index + 1);
      expect(first!.beatmap, JSON.stringify(set)).toEqual({
        ...expected,
        version: 'Fixture Insane',
      });
    }
    website.on('GET /users/6000001/scores/best', answer({ covers: {} }));
    expect((await client.userBest(6000001, 50))[0]).not.toHaveProperty('beatmap');
  });
});

describe('scores and replays', () => {
  it('reads a score with the beatmap it came with, its ranked date from the lookup', async () => {
    const { client, website } = setupClient(root);
    website.on('GET /scores/5000000001', { json: fixture('score-lazer') });
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    expect(await client.score({ kind: 'score', id: 5000000001 })).toEqual({
      score: LAZER_SCORE_WITH_BEATMAP,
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

  it('is not given an expired beatmap with a score when the lookup fails', async () => {
    const { client, website, clock } = setupClient(root);
    const { id } = fixture('score-lazer') as { id: number };
    website.on('GET /beatmaps/lookup', { json: { ...fixture('beatmap-lookup'), passcount: 1 } });
    expect(await client.beatmap(MD5)).toMatchObject({ passCount: 1 });
    clock.time += 31 * 24 * 3600_000;
    website.on(`GET /scores/${id}`, { json: fixture('score-lazer') });
    website.on('GET /beatmaps/lookup', { status: 503, json: {} });
    const { beatmap } = await client.score({ kind: 'score', id });
    expect(beatmap).toEqual({ ...BEATMAP, rankedDate: null });
  });

  it('takes any 404 of a replay download as the website’s word that it has none', async () => {
    const { client, website } = setupClient(root);
    const { id } = fixture('score-lazer') as { id: number };
    website.on(`GET /scores/${id}`, { json: fixture('score-lazer') });
    website.on('GET /beatmaps/lookup', { json: fixture('beatmap-lookup') });
    website.on(`GET /scores/${id}/download`, { status: 404 });
    await expect(client.downloadReplay({ kind: 'score', id })).rejects.toMatchObject({
      code: 'REPLAY_UNAVAILABLE',
    });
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
    expect(first.score).toEqual(LAZER_SCORE_WITH_BEATMAP);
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
