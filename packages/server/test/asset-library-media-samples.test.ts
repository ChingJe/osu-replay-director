/**
 * Which media files the library takes as they are: MOV, Matroska (also with H.264 and several
 * sound tracks, cut short or without cues), fragmented MP4 and M4A are added with the kind their
 * tracks give; files that would have to be converted are refused with what is wrong; a file of a
 * kind that was not asked for is refused. The files are the local data folder's media samples,
 * made by `scripts/make-media-samples.mjs`.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { AssetType } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../../../test-support/local-data.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const MEDIA: readonly AssetType[] = ['mp4', 'webm', 'mov', 'mkv', 'm4a'];

let root: string;
let library: AssetLibrary;

beforeEach(async () => {
  root = await makeTempRoot();
  const folder = path.join(root, 'assets');
  await mkdir(folder, { recursive: true });
  library = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    media: inProcessChecks,
  });
});

afterEach(async () => {
  await removeTempRoot(root);
});

const sample = (name: string): string => path.join(LOCAL_DIR, 'media-samples', name);

describeWithLocalData('adding media files', [LOCAL_FILES.mediaSampleManifest], () => {
  const TAKEN: readonly [string, string][] = [
    ['obs-mkv.mkv', 'mkv'],
    ['obs-mkv-live.mkv', 'mkv'],
    ['obs-mkv-cut.mkv', 'mkv'],
    ['rotated.mkv', 'mkv'],
    ['obs-fragmented.mp4', 'mp4'],
    ['aac-51.mp4', 'mp4'],
    ['aac-48k.mp4', 'mp4'],
    ['vp9-opus.webm', 'webm'],
    ['mono.m4a', 'm4a'],
    ['opus.mka', 'mkv'],
  ];

  it('takes each file as the kind its tracks give, and lists the kinds in the library', async () => {
    for (const [name, type] of TAKEN) {
      const info = await library.addFile(sample(name), MEDIA);
      expect(info, name).toMatchObject({ type, name });
      expect(info.durationMs, name).toBeGreaterThan(1000);
    }
    expect((await library.list()).map((asset) => asset.type)).toEqual(
      expect.arrayContaining(['mkv', 'm4a', 'mp4', 'webm']),
    );
  });

  const REFUSED: readonly [string, RegExp][] = [
    ['hevc-pq.mp4', /converted/i],
    ['iphone-hlg.mov', /converted/i],
    ['prores-pcm.mov', /converted/i],
    ['h264-high10.mp4', /converted/i],
    ['h264-interlaced.mp4', /converted/i],
    ['mpeg4.avi', /./],
  ];
  it.each(REFUSED)('refuses %s, which has to be converted', async (name, why) => {
    await expect(library.addFile(sample(name), MEDIA)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(why),
    });
  });

  it('refuses a kind that was not asked for', async () => {
    await expect(library.addFile(sample('mono.m4a'), ['mp4', 'webm'])).rejects.toBeInstanceOf(
      Error,
    );
  });
});
