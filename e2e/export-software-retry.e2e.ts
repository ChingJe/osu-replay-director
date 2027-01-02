// End-to-end check of the built-in encoder's software retry. A test hook makes the hardware
// video encoder stall like a graphics driver at fault (it takes frames and never outputs one) and
// shortens the time the encoder may be quiet, so the app has to notice, start the export again
// with software encoding, and finish a valid video. The retry is seen in the queue row and in the
// log; a retry that is cancelled leaves no file. What the watchdog does with every kind of stall
// is checked by unit tests; this is the part only the running app can show.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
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
  exportEnd,
  probe,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { setRenderSwitches } from './render-switches.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/** How long the hardware encoder may be quiet before the app gives up on it, ms (the test hook). */
const QUIET_MS = 1500;

/** Two seconds of the play, no cards: 60 frames at 30 fps. */
const PROGRAM: TimelinePlan = {
  ...TEST_PLAN,
  keep: [{ start: 500, end: 2500 }],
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
  job.video = { ...job.video, width: 1280, height: 720, fps: 30 };
  job.timeline = editTimelineOf(PROGRAM, job);
  job.output = { folder: videos, fileNameTemplate: 'video', range: null };
  // The hardware encoder of the render window stalls, and 1.5 s of quiet are enough to say so.
  await setRenderSwitches(page, { ordTestStallHardwareEncoder: String(QUIET_MS) });
});

afterAll(async () => {
  await launched?.close();
});

/** The lines of the application's log so far. */
async function logLines(): Promise<string[]> {
  const folder = await launched.app.evaluate(({ app }) => app.getPath('logs'));
  const text = await readFile(path.join(folder, 'ord.log'), 'utf8').catch(() => '');
  return text.split('\n');
}

/** A copy of the job with its own file name. */
function named(fileNameTemplate: string, change?: (copy: ExportJob) => void): ExportJob {
  const copy = structuredClone(job);
  copy.output.fileNameTemplate = fileNameTemplate;
  change?.(copy);
  return copy;
}

describeWithFfmpeg('The built-in encoder when the hardware encoder stalls', () => {
  it('starts again with software encoding and finishes the video', async () => {
    const item = await runExport(page, named('retried'), 120_000);
    expect(item.error).toBeNull();
    expect(item.state).toBe('done');
    // The queue row said so, and the log has the step.
    expect(item.progress?.softwareRetry).toBe(true);
    const lines = await untilValue(logLines, (all) => all.some((line) => /software/i.test(line)), {
      timeoutMs: 10_000,
      intervalMs: 100,
    });
    const retry = lines.filter((line) => line.includes(`Export ${item.id.slice(0, 8)}:`));
    expect(retry.some((line) => line.includes('hardware encoder gave no sign of life'))).toBe(true);
    expect(retry.some((line) => line.includes('starting over with software encoding'))).toBe(true);
    // A whole, valid video: every frame, one audio track, no partial file left beside it.
    const probed = probe(videoFile(videos, item));
    const frames = item.progress?.frames ?? 0;
    expect(frames).toBe(60);
    expect(probed.video).toMatchObject({ codec: 'h264', width: 1280, height: 720, frames });
    expect(probed.audio).toMatchObject({ codec: 'opus', channels: 2 });
    expect((await readdir(videos)).filter((name) => name.includes('retried'))).toEqual([
      path.basename(videoFile(videos, item)),
    ]);
    expect(render.errors).toEqual([]);
  });

  it('can be cancelled during the retry and leaves no file', async () => {
    // Motion blur makes the software pass long enough to cancel in the middle of it.
    const queued = await invoke(page, 'export.enqueue', {
      job: named('cancelled-retry', (copy) => {
        copy.video.motionBlur = { enabled: true, frames: 16, shutter: 1 };
      }),
    });
    const stateOf = async () =>
      (await invoke(page, 'export.queue', {})).items.find((item) => item.id === queued.id);
    await untilValue(
      stateOf,
      (item) => item?.state === 'running' && item.progress?.softwareRetry === true,
      { timeoutMs: 60_000, intervalMs: 50 },
    );
    await invoke(page, 'export.cancel', { id: queued.id });
    expect((await exportEnd(page, queued.id, 60_000)).state).toBe('cancelled');
    expect((await readdir(videos)).filter((name) => name.startsWith('cancelled-retry'))).toEqual(
      [],
    );
    expect(render.errors).toEqual([]);
  });
});
