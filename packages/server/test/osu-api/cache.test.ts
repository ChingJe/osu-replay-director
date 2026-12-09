import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiCache, CACHE_LIFETIMES } from '../../src/osu-api/cache.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';

const DAY = 24 * 3600_000;

let root: string;
let time: number;
let cache: ApiCache;
let folder: string;

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'cache', 'osu-api');
  time = 1_700_000_000_000;
  cache = new ApiCache({ folder, now: () => time });
});

afterEach(() => removeTempRoot(root));

describe('ApiCache', () => {
  it('answers what was stored, with when', async () => {
    const value = { a: 1, list: ['x', null], nested: { b: true } };
    await cache.set('user', 'id:2', value);
    expect(await cache.get('user', 'id:2')).toEqual({ value, storedAt: time });
    expect(await cache.get('user', 'id:3')).toBeNull();
    // The kind is part of the key.
    expect(await cache.get('userBest', 'id:2')).toBeNull();
  });

  it('keeps a stored null (a beatmap the website does not have)', async () => {
    await cache.set('beatmap', 'md5:x', null);
    expect(await cache.get('beatmap', 'md5:x')).toEqual({ value: null, storedAt: time });
  });

  it('forgets each kind after its lifetime', async () => {
    expect(CACHE_LIFETIMES).toEqual({
      beatmap: 7 * DAY,
      leaderboard: 3600_000,
      user: 3600_000,
      userBest: 3600_000,
      picture: 30 * DAY,
      score: DAY,
    });
    const start = time;
    for (const kind of Object.keys(CACHE_LIFETIMES) as (keyof typeof CACHE_LIFETIMES)[]) {
      time = start;
      await cache.set(kind, 'k', { status: 'pending' });
      time = start + CACHE_LIFETIMES[kind] - 1;
      expect(await cache.get(kind, 'k'), kind).not.toBeNull();
      time = start + CACHE_LIFETIMES[kind];
      expect(await cache.get(kind, 'k'), kind).toBeNull();
    }
  });

  it('keeps leaderboards, players and best scores for the time the setting gives', async () => {
    let refreshMs = 6 * 3600_000;
    const settable = new ApiCache({ folder, now: () => time, refreshMs: () => refreshMs });
    const start = time;
    for (const kind of ['leaderboard', 'user', 'userBest'] as const) {
      time = start;
      await settable.set(kind, 'k', { a: 1 });
      // Two hours old with 6 hours: still served.
      time = start + 2 * 3600_000;
      expect(await settable.get(kind, 'k'), kind).not.toBeNull();
      // Twenty minutes old with 15 minutes: asked again. The setting applies to what is stored.
      refreshMs = 15 * 60_000;
      time = start + 20 * 60_000;
      expect(await settable.get(kind, 'k'), kind).toBeNull();
      time = start + 14 * 60_000;
      expect(await settable.get(kind, 'k'), kind).not.toBeNull();
      refreshMs = 6 * 3600_000;
    }
  });

  it('keeps beatmaps, scores and pictures for their own times whatever the setting says', async () => {
    const settable = new ApiCache({ folder, now: () => time, refreshMs: () => 15 * 60_000 });
    const start = time;
    for (const kind of ['beatmap', 'score', 'picture'] as const) {
      time = start;
      await settable.set(kind, 'k', { status: 'pending' });
      time = start + 3600_000;
      expect(await settable.get(kind, 'k'), kind).not.toBeNull();
    }
  });

  it('uses one hour when the setting cannot be read', async () => {
    const broken = new ApiCache({
      folder,
      now: () => time,
      refreshMs: () => Promise.reject(new Error('no settings')),
    });
    const start = time;
    await broken.set('user', 'k', { a: 1 });
    time = start + 3600_000 - 1;
    expect(await broken.get('user', 'k')).not.toBeNull();
    time = start + 3600_000;
    expect(await broken.get('user', 'k')).toBeNull();
  });

  it('keeps ranked, loved and approved beatmaps for 30 days', async () => {
    const start = time;
    for (const status of ['ranked', 'loved', 'approved']) {
      time = start;
      await cache.set('beatmap', status, { status });
      time = start + 30 * DAY - 1;
      expect(await cache.get('beatmap', status), status).not.toBeNull();
      time = start + 30 * DAY;
      expect(await cache.get('beatmap', status), status).toBeNull();
    }
    for (const status of ['qualified', 'graveyard']) {
      time = start;
      await cache.set('beatmap', status, { status });
      time = start + 7 * DAY;
      expect(await cache.get('beatmap', status), status).toBeNull();
    }
  });

  it('treats an entry from the future (clock turned back) as stale', async () => {
    await cache.set('user', 'k', 1);
    time -= 1000;
    expect(await cache.get('user', 'k')).toBeNull();
  });

  it('reads the files of another format of a kind as missing, and only of that kind', async () => {
    await cache.set('beatmap', 'b', { status: 'pending' });
    await cache.set('user', 'u', { name: 'x' });
    // Files of another version, as a newer release would write them.
    for (const name of await readdir(folder)) {
      const file = path.join(folder, name);
      const entry = JSON.parse(await readFile(file, 'utf-8'));
      if (entry.key.startsWith('user:'))
        await writeFile(file, JSON.stringify({ ...entry, version: 2 }));
    }
    expect(await cache.get('beatmap', 'b')).not.toBeNull();
    expect(await cache.get('user', 'u')).toBeNull();
  });

  it('names files by the SHA-256 of the key and writes the documented JSON', async () => {
    await cache.set('score', 'score:5', { ok: true });
    const names = await readdir(folder);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^[0-9a-f]{64}$/);
    const json = JSON.parse(await readFile(path.join(folder, names[0] as string), 'utf-8'));
    expect(json).toEqual({ version: 1, key: 'score:score:5', storedAt: time, value: { ok: true } });
  });

  it('counts a damaged or foreign file as missing', async () => {
    await cache.set('user', 'k', { ok: true });
    const [name] = await readdir(folder);
    const file = path.join(folder, name as string);
    for (const contents of [
      '',
      '{"version":1,',
      'null',
      JSON.stringify({ version: 2, key: 'user:k', storedAt: time, value: 1 }),
      JSON.stringify({ version: 1, key: 'user:other', storedAt: time, value: 1 }),
      JSON.stringify({ version: 1, key: 'user:k', storedAt: 'now', value: 1 }),
      JSON.stringify({ version: 1, key: 'user:k', storedAt: time }),
      `${JSON.stringify({ version: 1, key: 'user:k', storedAt: time, value: 1 })}\nbytes`,
    ]) {
      await writeFile(file, contents);
      expect(await cache.get('user', 'k'), contents).toBeNull();
    }
    // And is replaced by the next answer.
    await cache.set('user', 'k', { ok: 2 });
    expect((await cache.get('user', 'k'))?.value).toEqual({ ok: 2 });
  });

  it('reports its size, the pictures kept in it included, and clears everything', async () => {
    expect(await cache.size()).toBe(0);
    await cache.set('user', 'a', { name: 'x'.repeat(100) });
    await mkdir(path.join(folder, 'pictures'));
    await writeFile(path.join(folder, 'pictures', `${'a'.repeat(64)}.png`), new Uint8Array(1000));
    const size = await cache.size();
    expect(size).toBeGreaterThan(1100);
    await cache.clear();
    expect(await cache.size()).toBe(0);
    expect(await cache.get('user', 'a')).toBeNull();
    // Usable again after clearing.
    await cache.set('user', 'a', 1);
    expect((await cache.get('user', 'a'))?.value).toBe(1);
  });
});
