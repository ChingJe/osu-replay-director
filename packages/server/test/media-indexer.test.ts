import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { quietFor } from '../../../test-support/timing.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { makeMp4, makeWebm } from '../../../test-support/videos.ts';
import { vorbisConfig } from '../../../test-support/vorbis-headers.ts';
import { temporaryName } from '../src/media/index-temporary.ts';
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
      workerFile: mediaWorkers().indexWorker,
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

  it('does not leave the index of the old file standing when it is forgotten while being made', async () => {
    await addVideo(KEY, 9);
    const making = indexer.ensure(KEY);
    await indexer.forget(KEY);
    await making;
    await expect(readFile(indexer.fileOf(KEY))).rejects.toMatchObject({ code: 'ENOENT' });
    // The file is another one now: its index is made of it.
    await addVideo(KEY, 12);
    await indexer.ensure(KEY);
    const bytes = new Uint8Array(await readFile(indexer.fileOf(KEY)));
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const header = JSON.parse(Buffer.from(bytes.subarray(4, 4 + length)).toString());
    expect(header).toMatchObject({ video: { frames: 12 } });
  });

  it('makes the index again when the one there is cut, of another version or of another file', async () => {
    await addVideo(KEY);
    await indexer.ensure(KEY);
    const out = indexer.fileOf(KEY);
    const good = new Uint8Array(await readFile(out));
    // A disk that filled up: the pages are missing.
    await writeFile(out, good.subarray(0, good.length - 30));
    await indexer.ensure(KEY);
    expect(new Uint8Array(await readFile(out))).toEqual(good);
    // Nothing a header can be read from.
    await writeFile(out, 'junk');
    await indexer.ensure(KEY);
    expect(new Uint8Array(await readFile(out))).toEqual(good);
    // Another version of the format.
    const length = new DataView(good.buffer, good.byteOffset).getUint32(0, true);
    const header = Buffer.from(good.subarray(4, 4 + length))
      .toString()
      .replace(/"version":(\d+)/, (_, version) => `"version":${Number(version) - 1}`);
    expect(header).not.toBe(Buffer.from(good.subarray(4, 4 + length)).toString());
    const old = Buffer.from(header);
    const bytes = new Uint8Array(4 + old.length + (good.length - 4 - length));
    new DataView(bytes.buffer).setUint32(0, old.length, true);
    bytes.set(old, 4);
    bytes.set(good.subarray(4 + length), 4 + old.length);
    await writeFile(out, bytes);
    await indexer.ensure(KEY);
    expect(new Uint8Array(await readFile(out))).toEqual(good);
    // The file changed under its key (another size).
    await writeFile(files.get(KEY)!, makeMp4({ samples: samples(13), width: 64, height: 36 }));
    await indexer.ensure(KEY);
    const changed = new Uint8Array(await readFile(out));
    const changedLength = new DataView(changed.buffer, changed.byteOffset).getUint32(0, true);
    const changedHeader = JSON.parse(
      Buffer.from(changed.subarray(4, 4 + changedLength)).toString(),
    );
    expect(changedHeader.video.frames).toBe(13);
  });

  it('makes the index of version 2 again, which had the AAC of a Matroska file late by its delay', async () => {
    const file = path.join(root, 'recording.mkv');
    const media = makeWebm({
      docType: 'matroska',
      frames: [{ time: 0, key: true, size: 10 }],
      codecId: 'V_VP8',
      sounds: [
        {
          codecId: 'A_AAC',
          codecDelay: 21_333_333,
          blocks: Array.from({ length: 9 }, (_, i) => ({ time: i * 21, sizes: [10] })),
        },
      ],
    });
    await mkdir(root, { recursive: true });
    await writeFile(file, media);
    files.set(KEY, file);
    await indexer.ensure(KEY);
    const out = indexer.fileOf(KEY);
    const headerOf = async () => {
      const bytes = await readFile(out);
      const length = bytes.readUInt32LE(0);
      return { bytes, length, header: JSON.parse(bytes.toString('utf8', 4, 4 + length)) };
    };
    const made = await headerOf();
    expect(made.header.sounds[0].startUs).toBe(-21_333);
    const [sound] = made.header.sounds;
    const old = { ...made.header, version: 2, sounds: [{ ...sound, startUs: 0 }] };
    const json = Buffer.from(JSON.stringify(old));
    const length = Buffer.alloc(4);
    length.writeUInt32LE(json.length);
    await writeFile(out, Buffer.concat([length, json, made.bytes.subarray(4 + made.length)]));
    await indexer.ensure(KEY);
    expect((await headerOf()).bytes.equals(made.bytes)).toBe(true);
  });

  it('makes the index of version 3 again, which had Vorbis start at its silent first packet', async () => {
    const file = path.join(root, 'recording.webm');
    const media = makeWebm({
      frames: [{ time: 0, key: true, size: 10 }],
      codecId: 'V_VP8',
      sounds: [
        {
          codecId: 'A_VORBIS',
          codecPrivate: vorbisConfig({ channels: 1, modes: [false, true] }),
          sampleRate: 44_100,
          blocks: [3, 43, 67, 91].map((time, i) => ({ time, sizes: [8], fill: i === 0 ? 0 : 2 })),
        },
      ],
    });
    await mkdir(root, { recursive: true });
    await writeFile(file, media);
    files.set(KEY, file);
    await indexer.ensure(KEY);
    const out = indexer.fileOf(KEY);
    const made = await readFile(out);
    const length = made.readUInt32LE(0);
    const header = JSON.parse(made.toString('utf8', 4, 4 + length));
    expect(header.sounds[0].startUs).toBe(43_000);
    const old = { ...header, version: 3, sounds: [{ ...header.sounds[0], startUs: 3000 }] };
    const json = Buffer.from(JSON.stringify(old));
    const oldLength = Buffer.alloc(4);
    oldLength.writeUInt32LE(json.length);
    await writeFile(out, Buffer.concat([oldLength, json, made.subarray(4 + length)]));
    await indexer.ensure(KEY);
    expect((await readFile(out)).equals(made)).toBe(true);
  });

  it('removes the half-written files a crash left, and makes the index of a file given by its path', async () => {
    const folder = path.join(root, 'media-index');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${KEY}.ordidx.99.tmp`), 'half');
    const added = path.join(root, 'added.mp4');
    await writeFile(added, makeMp4({ samples: samples(5), width: 64, height: 36 }));
    // The library does not have it yet (it is being added): the path is given.
    await indexer.ensure(KEY, added);
    expect(await readdir(folder)).toEqual([`${KEY}.ordidx`]);
    // Only checking: nothing is kept, and what cannot be indexed says why.
    await indexer.verify(added);
    const text = path.join(root, 'text.mp4');
    await writeFile(text, 'not a movie');
    await expect(indexer.verify(text)).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });
    expect(await readdir(folder)).toEqual([`${KEY}.ordidx`]);
  });

  it('leaves no temporary file when an index takes too long', async () => {
    const slow = createMediaIndexer({
      folder: path.join(root, 'slow-index'),
      resolveFile: async (key) => files.get(key) ?? null,
      workerFile: mediaWorkers().indexWorker,
      timeoutMs: 1,
    });
    // A file big enough that the worker cannot be done in a millisecond.
    const file = path.join(root, 'big.mp4');
    await writeFile(file, makeMp4({ samples: samples(20_000), width: 64, height: 36 }));
    files.set(KEY, file);
    await expect(slow.ensure(KEY)).rejects.toMatchObject({ code: 'INTERNAL' });
    // A late temporary file from the timed-out worker must not appear.
    await quietFor(300);
    expect(
      (await readdir(path.join(root, 'slow-index'))).filter((name) => name.endsWith('.tmp')),
    ).toEqual([]);
    await slow.close();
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
      pictures: root,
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

  it('answers 422 with the reason for a file of the library that cannot be indexed', async () => {
    const text = path.join(root, 'text.mp4');
    await writeFile(text, 'not a movie');
    files.set(KEY, text);
    const roots: OrdRoots = {
      songs: root,
      skins: root,
      replays: root,
      builtinSkins: root,
      assets: root,
      pictures: root,
      app: null,
      local: null,
      mediaIndex: { folder: path.join(root, 'media-index'), ensure: (key) => indexer.ensure(key) },
    };
    expect(await resolveOrdUrl(`ord://media-index/${KEY}`, roots)).toMatchObject({
      ok: false,
      status: 422,
      reason: expect.stringMatching(/not an MP4|no video/),
    });
  });

  it('writes each request to a file of its own, so a retry is not under the clean-up of a timeout', () => {
    const out = path.join(root, 'x.ordidx');
    expect(temporaryName(out, 1)).not.toBe(temporaryName(out, 2));
    expect(temporaryName(out, 1).endsWith('.tmp')).toBe(true);
  });

  it('gives a file more time the larger it is', () => {
    expect(indexTimeoutMs(10 * 1024 ** 3)).toBeGreaterThan(indexTimeoutMs(1024));
  });
});
