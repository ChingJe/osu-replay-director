import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LayoutPreset } from '@ord/core';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { layoutPresetArchive } from '../../../test-support/layout-preset-archives.ts';
import { layoutPresetWithAsset } from '../../../test-support/layout-presets.ts';
import { headerOnlyFiles, toneWav } from '../../../test-support/sounds.ts';
import {
  readLayoutPresetArchive,
  writeLayoutPresetArchive,
} from '../src/layout-presets/archive.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
  await mkdir(root, { recursive: true });
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** A layout preset packing `file` as a sound of kind `type`, and its archive's path. */
async function packed(
  file: Uint8Array,
  type: 'wav' | 'mp3',
): Promise<{ layoutPreset: LayoutPreset; archive: string }> {
  const layoutPreset = layoutPresetWithAsset(file, sha256Hex(file));
  layoutPreset.assets[0] = { ...layoutPreset.assets[0]!, type, name: `sound.${type}` };
  const archive = path.join(root, 'sound.ordlayout');
  await writeFile(
    archive,
    layoutPresetArchive(layoutPreset, new Map([[layoutPreset.assets[0].sha256, file]])),
  );
  return { layoutPreset, archive };
}

describe('sound files packed in a .ordlayout', () => {
  it('are read, unpacked, and written again unchanged', async () => {
    const wav = toneWav(300);
    const { layoutPreset, archive } = await packed(wav, 'wav');
    expect(await readLayoutPresetArchive(archive)).toEqual(layoutPreset);
    const unpacked = path.join(root, 'unpacked.wav');
    await readLayoutPresetArchive(archive, () => unpacked);
    expect((await readFile(unpacked)).equals(wav)).toBe(true);
    const again = path.join(root, 'again.ordlayout');
    await writeLayoutPresetArchive(again, layoutPreset, () => unpacked);
    expect(await readLayoutPresetArchive(again)).toEqual(layoutPreset);
  });

  it('are refused when they hold no sound or are not what their name says', async () => {
    const { archive } = await packed(headerOnlyFiles()['WAV without data']!, 'wav');
    await expect(readLayoutPresetArchive(archive)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: expect.stringMatching(/sound\.wav cannot be used \(The WAV file holds no sound\)/),
    });
    // A WAV file named as an MP3.
    const { archive: wrong } = await packed(toneWav(100), 'mp3');
    await expect(readLayoutPresetArchive(wrong)).rejects.toMatchObject({
      message: expect.stringMatching(/is not a mp3 file/),
    });
    await rm(archive, { force: true });
  });
});
