// End-to-end check that a real export goes on while the main window practises: the render window
// keeps reading the user's files, and draws every frame as it does without a practice.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';
import type { TimelinePlan } from '../test-support/timeline-plan.ts';
import { editTimelineOf } from './edit-timeline.ts';
import {
  difficultyKey,
  drawnFrameHashes,
  exportEnd,
  hashDrawnFrames,
  probe,
  renderWindowOf,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { answerImportDialog, invoke, launchApp, loadingPageHasLeft } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { untilValue } from './timing.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/** Six seconds of the play, no cards: 180 frames at 30 fps, each blurred from several. */
const PROGRAM: TimelinePlan = {
  ...TEST_PLAN,
  keep: [{ start: 500, end: 6500 }],
  intro: {
    playerCard: { enabled: false, duration: 2000 },
    beatmapCard: { enabled: false, duration: 2000 },
    music: 'none',
  },
  outro: { results: { enabled: false, duration: 2000 }, music: 'none' },
};

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let job: ExportJob;
let videos: string;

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
  videos = path.join(launched.tempDir, 'out');
  job = sampleExportJob();
  if (job.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  job.source = { ...job.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
  job.video = {
    ...job.video,
    width: 1280,
    height: 720,
    fps: 30,
    encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
  };
  job.timeline = editTimelineOf(PROGRAM, job);
  job.output = { folder: videos, fileNameTemplate: 'alone', range: null };
  await hashDrawnFrames(page);
});

afterAll(async () => {
  await launched?.close();
});

async function reloaded(): Promise<void> {
  await page.waitForEvent('framenavigated');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForFunction(loadingPageHasLeft, undefined, { timeout: 30_000 });
}

/** How many frames the render window has drawn of the export `id`. */
const drawnSoFar = (id: string) =>
  renderWindowOf(page).evaluate(
    (wanted) =>
      window.__ordTestExports?.exports[wanted]?.frameHashes.filter((hash) => hash !== null)
        .length ?? 0,
    id,
  );

describeWithFfmpeg('An export while practising', () => {
  it('finishes what runs and what waits, with the pictures drawn without a practice', async () => {
    const alone = await runExport(page, job);
    expect(alone.error).toBeNull();
    const expected = await drawnFrameHashes(page, alone);
    const frames = alone.progress?.frames ?? 0;
    expect(expected).toHaveLength(frames);

    // The first is drawing as the practice starts; the second starts during it.
    const running = await invoke(page, 'export.enqueue', {
      job: { ...job, output: { ...job.output, fileNameTemplate: 'running' } },
    });
    const next = await invoke(page, 'export.enqueue', {
      job: { ...job, output: { ...job.output, fileNameTemplate: 'next' } },
    });
    await untilValue(
      () => drawnSoFar(running.id),
      (drawn) => drawn > 0,
      { timeoutMs: 120_000 },
    );
    const started = reloaded();
    expect(await page.evaluate(() => window.__ordTestPractise!())).toBeNull();
    await started;
    await page.waitForSelector('#beatmap-sets[data-count="2"]', { timeout: 30_000 });
    // The render window is still told of the user's queue; the practising page is not.
    const ended = renderWindowOf(page).evaluate(
      (wanted) =>
        new Promise<string>((resolve) => {
          const stop = window.ord!.on('export.changed', (state) => {
            const item = state.items.find((each) => each.id === wanted);
            if (item?.state !== 'done' && item?.state !== 'failed') return;
            stop();
            resolve(item.state);
          });
        }),
      next.id,
    );
    expect(await drawnSoFar(running.id)).toBeLessThan(frames);
    expect(await drawnSoFar(next.id)).toBe(0);
    expect(await ended).toBe('done');
    expect(await page.$('.practice-bar')).not.toBeNull();

    const left = reloaded();
    await page.click('[data-action="practice-leave"]');
    await left;
    for (const id of [running.id, next.id]) {
      const item = await exportEnd(page, id);
      expect(item.error).toBeNull();
      expect(await drawnFrameHashes(page, item)).toEqual(expected);
      expect(probe(videoFile(videos, item)).video?.frames).toBe(frames);
    }
    expect(render.errors).toEqual([]);
  });
});
