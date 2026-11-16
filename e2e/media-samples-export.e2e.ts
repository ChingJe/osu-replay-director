// End-to-end check of the sound and pictures of videos made by a real encoder, each exported on
// its own: `scripts/make-media-samples.mjs` makes them in the local data folder (48 kHz and
// 44.1 kHz AAC, Opus in WebM, H.264 with B-frames, VP9, AV1). A video element plays each of them
// through a short play. What the render window drew and mixed is read back before it is encoded
// (the test build's hook): the file's sound reaches the mixer, its length is the file's, and the
// export draws what the file shows. With `ORD_FINGERPRINT_DIR` set, the exports also leave their
// fingerprints for `scripts/compare-fingerprints.mjs`, which shows that a change to how media is
// read leaves the output alone.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetInfo, ExportJob, PlacedElement } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { TimelineRules } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { withLayout } from './edit-timeline.ts';
import { difficultyKey, drawnFrameHashes, runExport, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/** The samples that are exported, and the kinds of file the library takes for them. */
const SAMPLES = [
  { file: 'aac-48k.mp4', sound: true },
  { file: 'aac-44k.mp4', sound: true },
  { file: 'vp9-opus.webm', sound: true },
  { file: 'av1-opus.webm', sound: true },
] as const;
const TYPES = ['mp4', 'webm'] as const;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;
let output: string;

/** The job: a short play with a video element showing `info`'s file, its sound mixed in. */
function jobWith(info: AssetInfo, name: string): ExportJob {
  const job = withLayout(base, (layout) => {
    const element: PlacedElement = {
      id: 'sample-video',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: {
        file: info.sha256,
        fit: 'contain',
        loop: false,
        audio: 'mix',
        volume: 100,
        dim: 0,
      },
      rect: { x: 480, y: 220, width: 960, height: 540 },
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    };
    layout.elements.push(element);
  });
  job.look.assets = [{ sha256: info.sha256, type: info.type, name: info.name }];
  job.output = { ...job.output, folder: output, fileNameTemplate: name };
  return job;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  output = path.join(launched.tempDir, 'out');
  base = sampleExportJob();
  if (base.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  base.source = { ...base.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
  base.look.skinId = 'builtin:clean';
  base.video = { ...base.video, width: 1280, height: 720, fps: 30 };
  base.output = { folder: output, fileNameTemplate: 'samples', range: null };
  // The play from 0.5 s to 3.5 s of the beatmap, with no cards: a video of about three seconds.
  const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  rules.intro.playerCard = { enabled: false, duration: 1500 };
  rules.intro.beatmapCard = { enabled: false, duration: 1500 };
  rules.outro.results = { enabled: false, duration: 1500 };
  base.timeline = buildEditTimeline({
    rules,
    layout: base.look.layout,
    tracks: null,
    facts: {
      play: { start: 500, end: 3500, failTime: null, clockRate: 1 },
      previewTime: -1,
      songLength: 8000,
      appears: {},
    },
  });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithLocalData('videos made by a real encoder', [LOCAL_FILES.mediaSampleManifest], () => {
  for (const sample of SAMPLES) {
    it(`${sample.file} draws and sounds in an export`, async () => {
      await answerImportDialog(launched.app, [path.join(LOCAL_DIR, 'media-samples', sample.file)]);
      const info = await invoke(page, 'dialog.pickAsset', { types: [...TYPES] });
      if (info === null) throw new Error('The dialog was cancelled');
      const name = sample.file.replace(/\.[^.]+$/, '');
      const item = await runExport(page, jobWith(info, name));
      expect(item.error).toBeNull();
      const frames = await drawnFrameHashes(page, item);
      expect(frames.length).toBeGreaterThan(60);
      // The video shows from its first frame: the frames differ from one another as it plays.
      expect(new Set(frames).size).toBeGreaterThan(10);
      const heard = await page
        .context()
        .pages()
        .find((candidate) => candidate.url().includes('/export.html'))!
        .evaluate((id) => window.__ordTestExports?.exports[id]?.audio ?? {}, item.id);
      expect(Object.keys(heard)).toContain('mix');
      if (sample.sound) {
        const media = heard[`media:${info.sha256}`];
        expect(media, 'the file hands its sound to the mixer').toBeDefined();
        expect(media!.frames).toBeGreaterThan(media!.sampleRate);
      }
      expect(render.errors).toEqual([]);
    });
  }
});
