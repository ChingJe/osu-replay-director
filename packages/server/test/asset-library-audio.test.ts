import { open, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUDIO_LIMITS } from '@ord/core';
import type { AssetType } from '@ord/core';
import { describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { solidPng } from '../../../test-support/images.ts';
import { sha256Hex } from '../../../test-support/layout-preset-archives.ts';
import {
  CONVERSIONS,
  convertSound,
  headerOnlyFiles,
  toneWav,
} from '../../../test-support/sounds.ts';
import type { Conversion } from '../../../test-support/sounds.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const SOUNDS: readonly AssetType[] = ['mp3', 'ogg', 'wav', 'flac'];

let root: string;
let folder: string;

function library(): AssetLibrary {
  return new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    now: () => Date.now() + 11 * 60 * 1000,
  });
}

async function file(name: string, bytes: Uint8Array): Promise<string> {
  const target = path.join(root, name);
  await writeFile(target, bytes);
  return target;
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('sound files in the asset library', () => {
  it('adds a WAV file under its hash, with its name, leaving no temporary file', async () => {
    const wav = toneWav(500);
    const assets = library();
    const added = await assets.addFile(await file('tone.wav', wav), SOUNDS);
    expect(added).toEqual({
      sha256: sha256Hex(wav),
      type: 'wav',
      name: 'tone.wav',
      bytes: wav.length,
      durationMs: 500,
    });
    expect((await readFile(path.join(folder, `${sha256Hex(wav)}.wav`))).equals(wav)).toBe(true);
    await expect(assets.addFile(await file('again.wav', wav), SOUNDS)).resolves.toEqual(added);
    expect((await readdir(folder)).sort()).toEqual([`${sha256Hex(wav)}.wav`, 'names.json']);
    expect(await assets.list()).toEqual([added]);
  });

  it('decides the kind by the bytes, not the name', async () => {
    const wav = toneWav(200);
    await expect(library().addFile(await file('song.mp3', wav), SOUNDS)).resolves.toMatchObject({
      type: 'wav',
      name: 'song.mp3',
    });
  });

  it('refuses files that only look like sound, and ones not asked for', async () => {
    const assets = library();
    for (const [name, bytes] of Object.entries(headerOnlyFiles())) {
      await expect(assets.addFile(await file('x.bin', bytes), SOUNDS), name).rejects.toMatchObject({
        code: 'UNSUPPORTED_TYPE',
      });
    }
    await expect(
      assets.addFile(await file('notes.wav', new TextEncoder().encode('just text')), SOUNDS),
    ).rejects.toMatchObject({ message: expect.stringMatching(/nor|not an MP3, Ogg, WAV or FLAC/) });
    await expect(
      assets.addFile(await file('picture.mp3', solidPng(2, 2, [0, 0, 0, 255])), SOUNDS),
    ).rejects.toMatchObject({ message: 'A PNG file cannot be used here.' });
    await expect(
      assets.addFile(await file('tone.wav', toneWav(100)), ['png', 'mp4']),
    ).rejects.toMatchObject({ message: 'A WAV file cannot be used here.' });
    await expect(
      assets.addFile(await file('text.wav', new TextEncoder().encode('just text')), ['png', 'mp4']),
    ).rejects.toBeDefined();
    expect((await readdir(folder)).filter((name) => !name.endsWith('.json'))).toEqual([]);
  });

  it('refuses a sound longer than 60 minutes and a file larger than 200 MB', async () => {
    const assets = library();
    // Sparse files: the header says 61 minutes of 8 kHz sound (or the file is simply too large).
    const long = path.join(root, 'long.wav');
    const head = toneWav(1, { sampleRate: 8000 });
    const dataBytes = 8000 * 2 * 61 * 60;
    head.writeUInt32LE(dataBytes, 40);
    await writeFile(long, head);
    let handle = await open(long, 'r+');
    await handle.truncate(44 + dataBytes);
    await handle.close();
    await expect(assets.addFile(long, SOUNDS)).rejects.toMatchObject({
      message: expect.stringMatching(/longer than 60 minutes/),
    });
    const big = path.join(root, 'big.wav');
    await writeFile(big, head);
    handle = await open(big, 'r+');
    await handle.truncate(AUDIO_LIMITS.bytes + 1);
    await handle.close();
    await expect(assets.addFile(big, SOUNDS)).rejects.toMatchObject({
      message: expect.stringMatching(/larger than 200 MB/),
    });
    expect((await readdir(folder)).filter((name) => !name.endsWith('.json'))).toEqual([]);
  });
});

describeWithFfmpeg('sound files converted by ffmpeg in the asset library', () => {
  const wav = toneWav(800, { channels: 2 });
  const kind = { mp3: 'mp3', vorbis: 'ogg', opus: 'ogg', flac: 'flac' } as const;
  for (const to of Object.keys(CONVERSIONS) as Conversion[]) {
    it(`adds ${to}, served by its hash`, async () => {
      const bytes = convertSound(wav, to);
      const added = await library().addFile(await file(`tone.${to}`, bytes), SOUNDS);
      expect(added).toMatchObject({
        type: kind[to],
        bytes: bytes.length,
        sha256: sha256Hex(bytes),
      });
    });
  }
});
