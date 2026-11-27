import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrdRoots } from '@ord/server';
import { handleOrdRequest } from '../src/app/protocol.ts';

let base: string;
let roots: OrdRoots;
const CONTENT = '0123456789';

beforeAll(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'ord-protocol-test-'));
  await mkdir(path.join(base, 'library', 'songs', 'set'), { recursive: true });
  await writeFile(path.join(base, 'library', 'songs', 'set', 'Audio.mp3'), CONTENT);
  await writeFile(path.join(base, 'library', 'songs', 'set', 'empty.wav'), '');
  await writeFile(path.join(base, 'secret.txt'), 'secret');
  roots = {
    songs: path.join(base, 'library', 'songs'),
    skins: path.join(base, 'library', 'skins'),
    replays: path.join(base, 'library', 'replays'),
    assets: path.join(base, 'library', 'assets'),
    pictures: path.join(base, 'cache', 'pictures'),
    builtinSkins: path.join(base, 'builtin'),
    app: null,
    local: null,
  };
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

function get(url: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Response> {
  return handleOrdRequest(new Request(url, { method, headers }), { roots });
}

describe('handleOrdRequest', () => {
  it('serves a whole file with its content type', async () => {
    const response = await get('ord://imported/songs/set/audio.MP3');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
    expect(response.headers.get('content-length')).toBe(String(CONTENT.length));
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(await response.text()).toBe(CONTENT);
  });

  it('serves byte ranges', async () => {
    const response = await get('ord://imported/songs/set/Audio.mp3', { Range: 'bytes=2-4' });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 2-4/10');
    expect(await response.text()).toBe('234');

    const suffix = await get('ord://imported/songs/set/Audio.mp3', { Range: 'bytes=-3' });
    expect(await suffix.text()).toBe('789');

    const outOfRange = await get('ord://imported/songs/set/Audio.mp3', { Range: 'bytes=10-' });
    expect(outOfRange.status).toBe(416);
    expect(outOfRange.headers.get('content-range')).toBe('bytes */10');
  });

  it('serves empty files', async () => {
    const response = await get('ord://imported/songs/set/empty.wav');
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });

  it('answers HEAD without a body', async () => {
    const response = await get('ord://imported/songs/set/Audio.mp3', {}, 'HEAD');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-length')).toBe('10');
    expect(await response.text()).toBe('');
  });

  it('counts the bytes it serves, by host, when asked', async () => {
    const served: [string, number][] = [];
    const ask = (url: string, headers: Record<string, string> = {}) =>
      handleOrdRequest(new Request(url, { headers }), {
        roots,
        onServed: (host, bytes) => served.push([host, bytes]),
      });
    await (await ask('ord://imported/songs/set/Audio.mp3')).text();
    await (await ask('ord://imported/songs/set/Audio.mp3', { Range: 'bytes=2-4' })).text();
    await ask('ord://imported/songs/set/none.mp3');
    expect(served).toEqual([
      ['imported', 10],
      ['imported', 3],
    ]);
  });

  it('answers nothing, not an error, for peaks that are not kept yet', async () => {
    const hash = 'd'.repeat(64);
    const response = await handleOrdRequest(new Request(`ord://media-peaks/${hash}/0`), {
      roots: { ...roots, mediaPeaks: path.join(base, 'cache', 'media-peaks') },
    });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    // Other missing files are still a 404.
    expect((await get(`ord://asset/${hash}`)).status).toBe(404);
  });

  it('rejects other methods', async () => {
    expect((await get('ord://imported/songs/set/Audio.mp3', {}, 'POST')).status).toBe(405);
  });

  it('returns 404 and 403 without leaking paths or contents', async () => {
    const missing = await get('ord://imported/songs/set/missing.mp3');
    expect(missing.status).toBe(404);
    const traversal = await get('ord://imported/songs/set/..%2f..%2f..%2fsecret.txt');
    expect(traversal.status).toBe(403);
    for (const response of [missing, traversal]) {
      const body = await response.text();
      expect(body).not.toContain(base);
      expect(body).not.toContain('secret');
    }
  });
});

describe('difficulty files', () => {
  it('are served up to the cap and refused above it, in any letter case', async () => {
    await mkdir(path.join(base, 'library', 'songs', 'big'), { recursive: true });
    const { MAX_BEATMAP_FILE_BYTES } = await import('@ord/server');
    await writeFile(path.join(base, 'library', 'songs', 'big', 'ok.osu'), 'x'.repeat(100));
    await writeFile(
      path.join(base, 'library', 'songs', 'big', 'Huge.OSU'),
      Buffer.alloc(MAX_BEATMAP_FILE_BYTES + 1),
    );
    expect((await get('ord://imported/songs/big/ok.osu')).status).toBe(200);
    const huge = await get('ord://imported/songs/big/Huge.OSU');
    expect(huge.status).toBe(422);
    expect(await huge.text()).toMatch(/too large/);
  });
});
