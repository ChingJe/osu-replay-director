import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Profile } from '@ord/core';
import { profileArchive, sha256Hex } from '../../../test-support/profile-archives.ts';
import { profileWithAsset } from '../../../test-support/profiles.ts';
import { headerOnlyFiles, toneWav } from '../../../test-support/sounds.ts';
import { readProfileArchive, writeProfileArchive } from '../src/profiles/archive.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
  await mkdir(root, { recursive: true });
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** A profile packing `file` as a sound of kind `type`, and its archive's path. */
async function packed(
  file: Uint8Array,
  type: 'wav' | 'mp3',
): Promise<{ profile: Profile; archive: string }> {
  const profile = profileWithAsset(file, sha256Hex(file));
  profile.assets[0] = { ...profile.assets[0]!, type, name: `sound.${type}` };
  const archive = path.join(root, 'sound.ordprofile');
  await writeFile(archive, profileArchive(profile, new Map([[profile.assets[0].sha256, file]])));
  return { profile, archive };
}

describe('sound files packed in a .ordprofile', () => {
  it('are read, unpacked, and written again unchanged', async () => {
    const wav = toneWav(300);
    const { profile, archive } = await packed(wav, 'wav');
    expect(await readProfileArchive(archive)).toEqual(profile);
    const unpacked = path.join(root, 'unpacked.wav');
    await readProfileArchive(archive, () => unpacked);
    expect((await readFile(unpacked)).equals(wav)).toBe(true);
    const again = path.join(root, 'again.ordprofile');
    await writeProfileArchive(again, profile, () => unpacked);
    expect(await readProfileArchive(again)).toEqual(profile);
  });

  it('are refused when they hold no sound or are not what their name says', async () => {
    const { archive } = await packed(headerOnlyFiles()['WAV without data']!, 'wav');
    await expect(readProfileArchive(archive)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: expect.stringMatching(/sound\.wav cannot be used \(The WAV file holds no sound\)/),
    });
    // A WAV file named as an MP3.
    const { archive: wrong } = await packed(toneWav(100), 'mp3');
    await expect(readProfileArchive(wrong)).rejects.toMatchObject({
      message: expect.stringMatching(/is not a mp3 file/),
    });
    await rm(archive, { force: true });
  });
});
