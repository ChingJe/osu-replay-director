/** The players looked up before: what the cache lists, and the pictures copied for one, with nothing asked of the website. */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { KeptPlayer, OsuUser } from '@ord/core';
import { AssetLibrary } from '../../src/assets/asset-library.ts';
import { ApiCache } from '../../src/osu-api/cache.ts';
import { KnownPlayers } from '../../src/osu-api/known-players.ts';
import { PictureStore } from '../../src/osu-api/pictures.ts';
import { makeGif, solidPng } from '../../../../test-support/images.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';

const AVATAR = 'https://a.ppy.sh/61?1.png';
const COVER = 'https://assets.ppy.sh/user-cover-presets/1/a.png';
const BADGE = 'https://assets.ppy.sh/profile-badges/one.png';
const HOUR = 3600_000;
const RED = [255, 0, 0, 255] as const;

let root: string;
let clock: number;
let cache: ApiCache;
let pictures: PictureStore;
let assets: AssetLibrary;
let players: KnownPlayers;
let asked: string[];
/** The pictures a project keeps, in the library. */
let kept: Map<string, Uint8Array>;

const keptPictures = {
  bytes: async (sha256: string) => {
    const bytes = kept.get(sha256);
    return bytes === undefined ? null : { type: 'png' as const, bytes };
  },
};

beforeEach(async () => {
  root = await makeTempRoot();
  clock = 1_000_000_000_000;
  asked = [];
  cache = new ApiCache({ folder: path.join(root, 'cache'), now: () => clock });
  pictures = new PictureStore({
    folder: path.join(root, 'pictures'),
    cache,
    fetch: async (url) => {
      asked.push(String(url));
      throw new Error('nothing is downloaded here');
    },
  });
  assets = new AssetLibrary({ folder: () => path.join(root, 'assets'), inUse: async () => [] });
  kept = new Map();
  players = new KnownPlayers({ cache, pictures, keptPictures, assets });
});

afterEach(async () => {
  await removeTempRoot(root);
});

function user(userId: number, patch: Partial<OsuUser> = {}): OsuUser {
  return {
    userId,
    username: `Invented ${userId}`,
    countryCode: 'NO',
    avatarUrl: null,
    globalRank: userId * 10,
    countryRank: null,
    pp: 100,
    accuracy: 0.9,
    playCount: 1,
    playTimeSeconds: 3600,
    level: 1,
    badges: 0,
    badgeList: [],
    coverUrl: null,
    countryName: 'Norway',
    monthlyPlayCounts: [],
    fetchedAt: clock,
    ...patch,
  };
}

/** Keeps a picture as the store does: its file by its hash, its address in the cache. */
async function keepPicture(url: string, bytes: Uint8Array, type = 'png'): Promise<string> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await mkdir(path.join(root, 'pictures'), { recursive: true });
  await writeFile(path.join(root, 'pictures', `${sha256}.${type}`), bytes);
  await cache.set('picture', url, { sha256, type });
  return sha256;
}

const names = async () => (await players.list()).map((player) => player.username);

describe('the list of players looked up before', () => {
  it('is empty before anyone was looked up', async () => {
    expect(await players.list()).toEqual([]);
  });

  it('lists each player once, the most recently looked up first, however old the answers', async () => {
    await cache.set('user', 'id:1', user(1));
    clock += HOUR;
    await cache.set('user', 'id:2', user(2));
    clock += HOUR;
    await cache.set('user', 'id:3', user(3, { username: 'Third' }));
    await cache.set('user', 'name:third', user(3, { username: 'Third' }));
    clock += 1000 * HOUR;
    expect(await names()).toEqual(['Third', 'Invented 2', 'Invented 1']);
  });

  it('takes the newer of two answers about one player', async () => {
    await cache.set('user', 'name:before', user(1, { username: 'Before', globalRank: 5 }));
    clock += HOUR;
    await cache.set('user', 'id:1', user(1, { username: 'After', globalRank: 4 }));
    expect(await players.list()).toEqual([
      {
        userId: 1,
        username: 'After',
        countryCode: 'NO',
        globalRank: 4,
        avatar: null,
        lookedUpAt: clock,
      },
    ]);
  });

  it('leaves out what is not a player: other kinds, damaged files and half-written ones', async () => {
    await cache.set('user', 'id:1', user(1));
    await cache.set('user', 'id:2', user(2));
    await cache.set('userBest', '1:100', []);
    await cache.set('user', 'id:3', { userId: 3 });
    await cache.set('user', 'id:4', null);
    const folder = path.join(root, 'cache');
    const second = createHash('sha256').update('user:id:2').digest('hex');
    const whole = await readFile(path.join(folder, second), 'utf-8');
    await writeFile(path.join(folder, second), whole.slice(0, whole.length - 20));
    await writeFile(path.join(folder, `${'f'.repeat(64)}.123.tmp`), whole);
    expect(await names()).toEqual(['Invented 1']);
  });

  it('looks up the pictures of the list in groups, not all at once', async () => {
    for (let id = 1; id <= 70; id++) {
      await cache.set('user', `id:${id}`, user(id, { avatarUrl: `${AVATAR}?${id}` }));
      clock += 1;
    }
    let under = 0;
    let most = 0;
    const counted = new KnownPlayers({
      cache,
      assets,
      keptPictures,
      pictures: {
        keptBytes: (url) => pictures.keptBytes(url),
        kept: async (url) => {
          most = Math.max(most, ++under);
          const found = await pictures.kept(url);
          under--;
          return found;
        },
      },
    });
    const list = await counted.list();
    expect(list.map((player) => player.userId)).toEqual(
      Array.from({ length: 70 }, (_, index) => 70 - index),
    );
    expect(most).toBe(32);
  });

  it('gives a kept picture however long ago it was downloaded', async () => {
    const profile = user(1, { avatarUrl: AVATAR, coverUrl: COVER });
    await cache.set('user', 'id:1', profile);
    const avatar = await keepPicture(AVATAR, solidPng(4, 4, RED));
    const cover = await keepPicture(COVER, solidPng(5, 4, RED));
    clock += 400 * 24 * HOUR;
    expect((await players.list())[0]!.avatar).toBe(avatar);
    const copy = await players.copy(1, ['avatar', 'cover']);
    expect(copy.avatar!.sha256).toBe(avatar);
    expect(copy.cover!.sha256).toBe(cover);
    expect(asked).toEqual([]);
  });

  it('gives the avatar only when its picture is kept', async () => {
    await cache.set('user', 'id:1', user(1, { avatarUrl: AVATAR }));
    await cache.set('user', 'id:2', user(2, { avatarUrl: 'https://a.ppy.sh/62?1.png' }));
    const sha256 = await keepPicture(AVATAR, solidPng(4, 4, RED));
    const list = await players.list();
    expect(list.find((player) => player.userId === 1)!.avatar).toBe(sha256);
    expect(list.find((player) => player.userId === 2)!.avatar).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe('copying a player looked up before', () => {
  const profile = () =>
    user(1, {
      avatarUrl: AVATAR,
      coverUrl: COVER,
      badges: 1,
      badgeList: [{ imageUrl: BADGE, description: 'One' }],
    });

  it('copies the kept pictures asked for into the asset folder, and downloads none', async () => {
    await cache.set('user', 'id:1', profile());
    const avatar = await keepPicture(AVATAR, solidPng(4, 4, RED));
    const badge = await keepPicture(BADGE, solidPng(5, 4, RED));
    const copy = await players.copy(1, ['avatar', 'cover', 'badges']);
    expect(copy.user).toEqual(profile());
    expect(copy.avatar).toMatchObject({
      sha256: avatar,
      type: 'png',
      name: 'Invented 1 avatar.png',
    });
    expect(copy.cover).toBeNull();
    expect(copy.badges.map((entry) => [entry.picture.sha256, entry.description])).toEqual([
      [badge, 'One'],
    ]);
    expect(
      (await readdir(path.join(root, 'assets'))).filter((name) => name.endsWith('.png')),
    ).toEqual([`${avatar}.png`, `${badge}.png`].sort());
    expect(asked).toEqual([]);
  });

  it('keeps one file of the same picture', async () => {
    await cache.set('user', 'id:1', profile());
    const avatar = await keepPicture(AVATAR, solidPng(4, 4, RED));
    await keepPicture(COVER, solidPng(4, 4, RED));
    const copy = await players.copy(1, ['avatar', 'cover']);
    expect(copy.cover!.sha256).toBe(avatar);
    expect(await assets.list()).toHaveLength(1);
  });

  it('copies nothing that was not asked for', async () => {
    await cache.set('user', 'id:1', profile());
    await keepPicture(AVATAR, solidPng(4, 4, RED));
    const copy = await players.copy(1, []);
    expect(copy.avatar).toBeNull();
    expect(await assets.list()).toEqual([]);
  });

  it('copies an animated GIF as it is', async () => {
    await cache.set('user', 'id:1', profile());
    const gif = makeGif(
      2,
      2,
      [RED, [0, 255, 0, 255], RED, RED],
      [
        { pixels: () => 0, delayMs: 100 },
        { pixels: () => 1, delayMs: 100 },
      ],
    );
    const sha256 = await keepPicture(AVATAR, gif, 'gif');
    const copy = await players.copy(1, ['avatar']);
    expect(copy.avatar).toMatchObject({ sha256, type: 'gif', name: 'Invented 1 avatar.gif' });
    const stored = await readFile(path.join(root, 'assets', `${sha256}.gif`));
    expect(new Uint8Array(stored)).toEqual(gif);
  });

  it('leaves out a GIF that cannot be read, names it and copies the rest', async () => {
    await cache.set('user', 'id:1', profile());
    const frame = { pixels: () => 0, delayMs: 100 };
    const palette = [RED, RED, RED, RED] as const;
    const endless = makeGif(2, 2, [...palette], [frame, frame]).slice(0, -1);
    const long = makeGif(1, 1, [...palette], new Array(1001).fill(frame));
    await keepPicture(AVATAR, endless, 'gif');
    const cover = await keepPicture(COVER, solidPng(4, 4, RED));
    await keepPicture(BADGE, long, 'gif');
    const copy = await players.copy(1, ['avatar', 'cover', 'badges']);
    expect(copy.avatar).toBeNull();
    expect(copy.cover!.sha256).toBe(cover);
    expect(copy.badges).toEqual([]);
    expect(copy.unread).toEqual(['profile picture', 'badge 1']);
    expect((await assets.list()).map(({ sha256 }) => sha256)).toEqual([cover]);
  });

  it('takes a picture whose file is not what its name says as not kept', async () => {
    await cache.set('user', 'id:1', profile());
    const sha256 = await keepPicture(AVATAR, solidPng(4, 4, RED));
    await writeFile(path.join(root, 'pictures', `${sha256}.png`), solidPng(6, 6, RED));
    await cache.set('picture', COVER, { sha256: '../../secrets', type: 'png' });
    const copy = await players.copy(1, ['avatar', 'cover']);
    expect(copy.avatar).toBeNull();
    expect(copy.cover).toBeNull();
    expect(await assets.list()).toEqual([]);
  });

  it('takes the newest answer, and one kept under the name alone', async () => {
    await cache.set('user', 'name:invented 1', profile());
    expect((await players.copy(1, [])).user.username).toBe('Invented 1');
    clock += HOUR;
    await cache.set('user', 'id:1', { ...profile(), username: 'Newer' });
    expect((await players.copy(1, [])).user.username).toBe('Newer');
  });

  it('leaves what was copied when the API cache is cleared afterwards', async () => {
    await cache.set('user', 'id:1', profile());
    await keepPicture(AVATAR, solidPng(4, 4, RED));
    const copy = await players.copy(1, ['avatar']);
    await cache.clear();
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([copy.avatar!.sha256]);
  });

  it('fails with NOT_FOUND for a player the cache holds no more', async () => {
    await cache.set('user', 'id:1', profile());
    await cache.clear();
    await expect(players.copy(1, [])).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('the player a project keeps', () => {
  /** The project's player as looked up now, their avatar kept in the library only. */
  function ofProject(patch: Partial<OsuUser> = {}): KeptPlayer {
    const bytes = solidPng(4, 4, RED);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    kept.set(sha256, bytes);
    return {
      user: user(7, { avatarUrl: AVATAR, ...patch }),
      fetchedAt: clock,
      pictures: [{ url: AVATAR, sha256 }],
    };
  }

  it('is listed and filled from with an empty cache, their picture too, asking nothing', async () => {
    const player = ofProject();
    const sha256 = player.pictures[0]!.sha256;
    expect(await players.list(player)).toEqual([
      {
        userId: 7,
        username: 'Invented 7',
        countryCode: 'NO',
        globalRank: 70,
        avatar: sha256,
        lookedUpAt: clock,
      },
    ]);
    const copy = await players.copy(7, ['avatar'], player);
    expect(copy.user).toEqual(player.user);
    expect(copy.avatar!.sha256).toBe(sha256);
    expect(await players.list()).toEqual([]);
    await expect(players.copy(7, [])).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(asked).toEqual([]);
  });

  it('is listed once, by the newer of their answer and the cached one', async () => {
    const player = ofProject({ username: 'Kept' });
    clock += HOUR;
    await cache.set('user', 'id:7', user(7, { username: 'Cached later' }));
    clock += HOUR;
    await cache.set('user', 'id:8', user(8));
    expect((await players.list(player)).map((entry) => entry.username)).toEqual([
      'Invented 8',
      'Cached later',
    ]);
    expect((await players.copy(7, [], player)).user.username).toBe('Cached later');
    clock += HOUR;
    const newer = ofProject({ username: 'Kept newer' });
    expect((await players.list(newer))[0]!.username).toBe('Kept newer');
    expect((await players.copy(7, [], newer)).user.username).toBe('Kept newer');
  });
});
