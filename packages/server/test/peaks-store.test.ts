import { mkdir, readFile, truncate, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MEDIA_INDEX_VERSION } from '../../core/src/media/index-file/format.ts';
import { PEAKS_PER_WINDOW, SOUND_WINDOW_FRAMES, parsePeaksFile } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PeaksStore } from '../src/media/peaks-store.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import type { OrdRoots } from '../src/ord-url.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const KEY = 'c'.repeat(64);

/** An index file with the header of a file with one sound track of `windows` windows at 48 kHz (no pages: the store reads only the header). */
function indexWithSound(windows: number): Uint8Array {
  const sound = {
    codec: 'aac',
    sampleRate: 48000,
    channels: 2,
    primingFrames: 0,
    startUs: 0,
    outputFrames: windows * SOUND_WINDOW_FRAMES - 100,
    pages: [],
  };
  const header = {
    format: 'osu-replay-director/media-index',
    version: MEDIA_INDEX_VERSION,
    key: KEY,
    fileBytes: 0,
    fingerprint: 'x',
    video: null,
    sounds: [sound],
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + json.length);
  new DataView(out.buffer).setUint32(0, json.length, true);
  out.set(json, 4);
  return out;
}

describe('peaks store', () => {
  let root: string;
  let store: PeaksStore;
  beforeEach(async () => {
    root = await makeTempRoot();
    const index = path.join(root, 'index.ordidx');
    await mkdir(root, { recursive: true });
    await writeFile(index, indexWithSound(3));
    store = new PeaksStore({
      folder: path.join(root, 'media-peaks'),
      indexFile: async () => index,
    });
  });
  afterEach(() => removeTempRoot(root));

  const peaks = (value: number): Float32Array => new Float32Array(PEAKS_PER_WINDOW).fill(value);

  it('does not write the peaks of a file after they were forgotten', async () => {
    const saving = store.save(KEY, 0, 0, peaks(0.5));
    await store.forget(KEY);
    await saving;
    await expect(readFile(store.fileOf(KEY, 0))).rejects.toMatchObject({ code: 'ENOENT' });
    // Peaks asked for after it are of the file as it is.
    await store.save(KEY, 0, 0, peaks(0.5));
    await readFile(store.fileOf(KEY, 0));
  });

  it('writes the windows it is given in place, one file for the track, and marks them written', async () => {
    await store.save(KEY, 0, 1, peaks(0.5));
    await store.save(KEY, 0, 0, peaks(0.25));
    const file = parsePeaksFile(new Uint8Array(await readFile(store.fileOf(KEY, 0))))!;
    expect(file.windows).toBe(3);
    expect(file.sampleRate).toBe(48000);
    expect([...file.written]).toEqual([1, 1, 0]);
    expect(file.peaks[0]).toBe(0.25);
    expect(file.peaks[PEAKS_PER_WINDOW]).toBe(0.5);
    expect(file.peaks[2 * PEAKS_PER_WINDOW]).toBe(0);
    // A window written again replaces its peaks.
    await store.save(KEY, 0, 1, peaks(0.75));
    const again = parsePeaksFile(new Uint8Array(await readFile(store.fileOf(KEY, 0))))!;
    expect(again.peaks[PEAKS_PER_WINDOW]).toBe(0.75);
  });

  it('makes the file again when the one kept is of another version or of a track of another length', async () => {
    const file = store.fileOf(KEY, 0);
    await store.save(KEY, 0, 0, peaks(0.25));
    const older = await readFile(file);
    older[4] = 1;
    await writeFile(file, older);
    await store.save(KEY, 0, 1, peaks(0.5));
    const made = parsePeaksFile(new Uint8Array(await readFile(file)))!;
    expect([...made.written]).toEqual([0, 1, 0]);
    // The index now says that the track is longer.
    await writeFile(path.join(root, 'index.ordidx'), indexWithSound(5));
    await store.save(KEY, 0, 4, peaks(0.75));
    const longer = parsePeaksFile(new Uint8Array(await readFile(file)))!;
    expect([...longer.written]).toEqual([0, 0, 0, 0, 1]);
    expect(longer.peaks[4 * PEAKS_PER_WINDOW]).toBe(0.75);
  });

  it('reads only the header of the index, however large the pages after it are', async () => {
    const index = path.join(root, 'large.ordidx');
    await writeFile(index, indexWithSound(3));
    // 3 GB, more than a file can be read into memory whole: only the header is read.
    await truncate(index, 3 * 1024 ** 3);
    const large = new PeaksStore({
      folder: path.join(root, 'media-peaks-large'),
      indexFile: async () => index,
    });
    await large.save(KEY, 0, 2, peaks(0.5));
    const file = parsePeaksFile(new Uint8Array(await readFile(large.fileOf(KEY, 0))))!;
    expect([...file.written]).toEqual([0, 0, 1]);
  });

  it('refuses a window the track does not have, peaks of another length and a track the file lacks', async () => {
    await expect(store.save(KEY, 0, 3, peaks(1))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(store.save(KEY, 0, 0, new Float32Array(5))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(store.save(KEY, 1, 0, peaks(1))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(store.save('nothex', 0, 0, peaks(1))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('is served by ord://media-peaks/<key>/<track> once written', async () => {
    const roots: OrdRoots = {
      songs: root,
      skins: root,
      replays: root,
      builtinSkins: root,
      assets: root,
      pictures: root,
      app: null,
      local: null,
      mediaPeaks: path.join(root, 'media-peaks'),
    };
    expect(await resolveOrdUrl(`ord://media-peaks/${KEY}/0`, roots)).toMatchObject({
      ok: false,
      status: 404,
    });
    await store.save(KEY, 0, 0, peaks(0.5));
    expect(await resolveOrdUrl(`ord://media-peaks/${KEY}/0`, roots)).toMatchObject({
      ok: true,
      filePath: store.fileOf(KEY, 0),
    });
    for (const bad of [`${KEY}/16`, `${KEY}/-1`, `${KEY}/x`, `nothex/0`, KEY]) {
      expect(await resolveOrdUrl(`ord://media-peaks/${bad}`, roots), bad).toMatchObject({
        ok: false,
      });
    }
  });
});
