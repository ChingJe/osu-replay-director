import { readFile, readdir, writeFile } from 'node:fs/promises';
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
      avatar: 7 * DAY,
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

  it('stores images as bytes, with their other fields', async () => {
    const data = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0a, 0x00, 0xff]).buffer;
    await cache.set('avatar', '2', { mime: 'image/png', data });
    const entry = await cache.get<{ mime: string; data: ArrayBuffer }>('avatar', '2');
    expect(entry?.value.mime).toBe('image/png');
    expect(entry?.value.data).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(entry?.value.data ?? new ArrayBuffer(0))]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0a, 0x00, 0xff,
    ]);
    await cache.set('avatar', 'bare', new Uint8Array([1, 2]).buffer);
    const bare = await cache.get<ArrayBuffer>('avatar', 'bare');
    expect([...new Uint8Array(bare?.value ?? new ArrayBuffer(0))]).toEqual([1, 2]);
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
      `${JSON.stringify({ version: 1, key: 'user:k', storedAt: time })}\nbytes`,
    ]) {
      await writeFile(file, contents);
      expect(await cache.get('user', 'k'), contents).toBeNull();
    }
    // And is replaced by the next answer.
    await cache.set('user', 'k', { ok: 2 });
    expect((await cache.get('user', 'k'))?.value).toEqual({ ok: 2 });
  });

  it('reports its size and clears everything', async () => {
    expect(await cache.size()).toBe(0);
    await cache.set('user', 'a', { name: 'x'.repeat(100) });
    await cache.set('avatar', 'b', new ArrayBuffer(1000));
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
