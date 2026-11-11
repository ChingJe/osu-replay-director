import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import { createMediaIndexer, indexTimeoutMs } from '../src/media/media-indexer.ts';
import type { MediaIndexer } from '../src/media/media-indexer.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import type { OrdRoots } from '../src/ord-url.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const KEY = 'a'.repeat(64);

const samples = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ size: 12, duration: 40, key: index % 4 === 0 }));

describe('media indexer', () => {
  let root: string;
  let indexer: MediaIndexer;
  let files: Map<string, string>;
  beforeEach(async () => {
    root = await makeTempRoot();
    files = new Map();
    indexer = createMediaIndexer({
      folder: path.join(root, 'media-index'),
      resolveFile: async (key) => files.get(key) ?? null,
    });
  });
  afterEach(async () => {
    await indexer.close();
    await removeTempRoot(root);
  });

  async function addVideo(key: string, frames = 9): Promise<void> {
    const file = path.join(root, `${key}.mp4`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, makeMp4({ samples: samples(frames), width: 64, height: 36 }));
    files.set(key, file);
  }

  it('makes the index of a file of the library in a worker, once, and finds it again', async () => {
    await addVideo(KEY);
    await Promise.all([indexer.ensure(KEY), indexer.ensure(KEY)]);
    const bytes = new Uint8Array(await readFile(indexer.fileOf(KEY)));
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const header = JSON.parse(Buffer.from(bytes.subarray(4, 4 + length)).toString());
    expect(header).toMatchObject({ key: KEY, video: { codec: 'h264', frames: 9 } });
    // A file that is there is not made again, and no temporary file is left.
    const before = (await readdir(path.dirname(indexer.fileOf(KEY)))).sort();
    await indexer.ensure(KEY);
    expect((await readdir(path.dirname(indexer.fileOf(KEY)))).sort()).toEqual(before);
    expect(before).toEqual([`${KEY}.ordidx`]);
  });

  it('refuses what is not in the library, not a key, or not media', async () => {
    await expect(indexer.ensure(KEY)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(indexer.ensure('../x')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    const other = 'b'.repeat(64);
    const text = path.join(root, 'text.mp4');
    await writeFile(text, 'not a movie');
    files.set(other, text);
    await expect(indexer.ensure(other)).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });
    expect(await readdir(path.join(root, 'media-index'))).toEqual([]);
  });

  it('is served by ord://media-index/<key> as a file, made when asked for', async () => {
    await addVideo(KEY);
    const roots: OrdRoots = {
      songs: root,
      skins: root,
      replays: root,
      builtinSkins: root,
      assets: root,
      avatars: root,
      app: null,
      local: null,
      mediaIndex: { folder: path.join(root, 'media-index'), ensure: (key) => indexer.ensure(key) },
    };
    const found = await resolveOrdUrl(`ord://media-index/${KEY}`, roots);
    expect(found).toMatchObject({ ok: true, filePath: indexer.fileOf(KEY) });
    expect(await resolveOrdUrl('ord://media-index/nothex', roots)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await resolveOrdUrl(`ord://media-index/${'c'.repeat(64)}`, roots)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(
      await resolveOrdUrl(`ord://media-index/${KEY}`, { ...roots, mediaIndex: null }),
    ).toMatchObject({ ok: false, status: 404 });
  });

  it('gives a file more time the larger it is', () => {
    expect(indexTimeoutMs(10 * 1024 ** 3)).toBeGreaterThan(indexTimeoutMs(1024));
  });
});
