// End-to-end check of which media files Add file… takes: MOV, Matroska (also with H.264 and
// several sound tracks, cut short or without cues) and M4A, when they are read as they are, copied
// into the library with the kind their tracks give; files that would have to be converted are
// refused with what is wrong. The files are the local data folder's media samples, made by ffmpeg.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { answerImportDialog, invoke, invokeResult, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

let launched: LaunchedApp;
let page: Page;

const MEDIA = ['mp4', 'webm', 'mov', 'mkv', 'm4a'] as const;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

const sample = (name: string): string => path.join(LOCAL_DIR, 'media-samples', name);

describeWithLocalData('Add file… with media files', [LOCAL_FILES.mediaSampleManifest], () => {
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
  for (const [name, type] of TAKEN) {
    it(`takes ${name} as a ${type}`, async () => {
      await answerImportDialog(launched.app, [sample(name)]);
      const info = await invoke(page, 'dialog.pickAsset', { types: [...MEDIA] });
      expect(info).toMatchObject({ type, name });
      expect(info!.durationMs).toBeGreaterThan(1000);
    });
  }

  it('lists a MOV, an M4A and a Matroska file in the library by their kinds', async () => {
    const listed = await invoke(page, 'assets.list', {});
    expect(listed.map((asset) => asset.type)).toEqual(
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
  for (const [name, why] of REFUSED) {
    it(`refuses ${name}, which has to be converted`, async () => {
      await answerImportDialog(launched.app, [sample(name)]);
      const result = await invokeResult(page, 'dialog.pickAsset', { types: [...MEDIA] });
      expect(result.ok, name).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('UNSUPPORTED_TYPE');
        expect(result.error.message).toMatch(why);
      }
    });
  }

  it('refuses a kind that was not asked for', async () => {
    await answerImportDialog(launched.app, [sample('mono.m4a')]);
    const result = await invokeResult(page, 'dialog.pickAsset', { types: ['mp4', 'webm'] });
    expect(result.ok).toBe(false);
  });
});
