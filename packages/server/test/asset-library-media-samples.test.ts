/**
 * Which media files the library takes as they are: MOV, Matroska (also with H.264 and several
 * sound tracks, cut short or without cues), fragmented MP4 and M4A are added with the kind their
 * tracks give; files that would have to be converted are refused with what is wrong; a file of a
 * kind that was not asked for is refused. The files are the local data folder's media samples,
 * made by `scripts/make-media-samples.mjs`.
 */
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { AssetType } from '@ord/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../../../test-support/local-data.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { createMediaIndexer } from '../src/media/media-indexer.ts';
import type { MediaIndexer } from '../src/media/media-indexer.ts';
import { createMediaInspector } from '../src/media/inspector.ts';
import type { MediaInspector } from '../src/media/inspector.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const MEDIA: readonly AssetType[] = ['mp4', 'webm', 'mov', 'mkv', 'm4a'];

let root: string;
let library: AssetLibrary;
let inspector: MediaInspector;
let indexer: MediaIndexer;

beforeEach(async () => {
  root = await makeTempRoot();
  const folder = path.join(root, 'assets');
  await mkdir(folder, { recursive: true });
  // As the application builds it: the files are read by the worker threads, and the index of a
  // file the library keeps is kept in the cache.
  inspector = createMediaInspector({ workerFile: mediaWorkers().mediaWorker });
  indexer = createMediaIndexer({
    folder: path.join(root, 'media-index'),
    resolveFile: async () => null,
    workerFile: mediaWorkers().indexWorker,
  });
  library = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    media: {
      inspect: (file) => inspector.inspect(file),
      index: (file, key, keep) => (keep ? indexer.ensure(key, file) : indexer.verify(file)),
    },
  });
});

afterEach(async () => {
  await indexer.close();
  await inspector.close();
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
      // A movie's index is kept for the windows that read it by range.
      if (['mp4', 'webm', 'mkv'].includes(type) && name !== 'opus.mka') {
        await expect(access(indexer.fileOf(info.sha256)), name).resolves.toBeUndefined();
      }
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
    await expect(library.addFile(sample('mono.m4a'), ['mp4', 'webm'])).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
    });
  });
});
