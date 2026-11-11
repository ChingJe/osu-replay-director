// End-to-end check that the frames of a video decode to the same pixels however the decoder is
// fed, through the file's index and the byte ranges of `ord://asset/` (how the studio reads
// videos): every frame in order, in a shuffled order that restarts the decoder at key frames
// again and again, and backwards. The three decodes must give the same pixels; another decoder's
// pixels are not available here (the fingerprints of the exports, compared with
// `scripts/compare-fingerprints.mjs`, show that a change leaves the drawn frames alone). The
// videos are made by a real encoder (the local data folder's media samples, and an H.264 file
// made here whose later I-frames are not IDR pictures). Frames are hashed in the page.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { ffmpeg } from './test-videos.ts';

let launched: LaunchedApp;
let page: Page;
let folder: string;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  folder = path.join(launched.tempDir, 'videos');
  await mkdir(folder, { recursive: true });
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

/** Adds `file` to the library; its hash. */
async function add(file: string): Promise<string> {
  await answerImportDialog(launched.app, [file]);
  const info = await invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm'] });
  if (info === null) throw new Error('The dialog was cancelled');
  return info.sha256;
}

/** The pixels of every frame of the library video `sha256`, decoded in order, shuffled and backwards. */
async function decodeEveryWay(sha256: string): Promise<Record<string, string[]>> {
  return page.evaluate(async (hash) => {
    const media = window.__ordTestMedia!;
    const inOrder = await media.frameHashes(hash, null);
    const count = inOrder.length;
    const shuffle = (n: number): number[] => {
      const order = Array.from({ length: n }, (_, i) => i);
      let state = 12345;
      for (let i = n - 1; i > 0; i--) {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        const j = state % (i + 1);
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      return order;
    };
    return {
      inOrder,
      shuffled: await media.frameHashes(hash, shuffle(count)),
      backwards: await media.frameHashes(
        hash,
        Array.from({ length: count }, (_, i) => count - 1 - i),
      ),
      again: await media.frameHashes(hash, null),
    };
  }, sha256);
}

/** Every way of reaching a frame gives the pixels it gave in order. */
function expectSame(name: string, hashes: Record<string, string[]>): void {
  const reference = hashes.inOrder!;
  expect(reference.length, name).toBeGreaterThan(10);
  expect(
    reference.every((hash) => hash !== ''),
    `${name}: every frame decoded`,
  ).toBe(true);
  // The frames are not all one picture.
  expect(new Set(reference).size, name).toBeGreaterThan(5);
  expect(hashes.shuffled, `${name}: shuffled`).toEqual(reference);
  expect(hashes.backwards, `${name}: backwards`).toEqual(reference);
  expect(hashes.again, `${name}: again`).toEqual(reference);
}

describeWithLocalData(
  'the frames of videos decode the same however they are reached',
  [LOCAL_FILES.mediaSampleManifest],
  () => {
    for (const name of ['aac-48k.mp4', 'vp9-opus.webm', 'av1-opus.webm']) {
      it(`${name}`, async () => {
        const sha256 = await add(path.join(LOCAL_DIR, 'media-samples', name));
        expectSame(name, await decodeEveryWay(sha256));
        expect(launched.consoleErrors).toEqual([]);
      }, 180_000);
    }
  },
);

describeWithFfmpeg('the frames of an H.264 video with open groups of pictures', () => {
  it('decode the same through the index', async () => {
    // I-frames that are not IDR pictures, each followed by B-frames that refer to the group before.
    const file = path.join(folder, 'Open groups.mp4');
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=320x180:rate=25:duration=4',
      '-c:v',
      'libx264',
      '-bf',
      '3',
      '-g',
      '10',
      '-x264-params',
      'open-gop=1:keyint=10:min-keyint=10:scenecut=0',
      '-pix_fmt',
      'yuv420p',
      '-y',
      file,
    ]);
    const sha256 = await add(file);
    expectSame('open groups', await decodeEveryWay(sha256));
  }, 180_000);

  it('decode the same when a long group makes the decoder go back across pages of the index', async () => {
    // Two key frames in 5,000 frames: a page of the index (4,096 frames) lies inside one group.
    const file = path.join(folder, 'Long group.mp4');
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=64x36:rate=50:duration=100',
      '-c:v',
      'libx264',
      '-bf',
      '2',
      '-g',
      '2500',
      '-x264-params',
      'keyint=2500:min-keyint=2500:scenecut=0',
      '-pix_fmt',
      'yuv420p',
      '-y',
      file,
    ]);
    const sha256 = await add(file);
    const picked = [4999, 10, 3000, 2600, 2499, 4500, 0, 2500, 4096, 4095];
    const hashes = await page.evaluate(
      async ([hash, order]) => {
        const media = window.__ordTestMedia!;
        return {
          all: await media.frameHashes(hash as string, null),
          some: await media.frameHashes(hash as string, order as number[]),
        };
      },
      [sha256, picked] as const,
    );
    for (const index of picked) {
      expect(hashes.some[index], `frame ${index}`).toBe(hashes.all[index]);
      expect(hashes.all[index]).not.toBe('');
    }
  }, 300_000);
});
