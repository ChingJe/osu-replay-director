// End-to-end check that a video of two hours uses memory for the part it shows: a recording of
// two hours (64x36, 60 frames a second at a constant bitrate, about 730 MB, AAC sound; the local
// data folder's media sample, made by `scripts/make-media-samples.mjs`) is added to the library,
// the playhead is moved about in it (frames decoded at places all over the file), and 30 seconds
// of it, from 1:23:41, are exported with its sound. The file is larger than the memory allowed,
// so a reader that holds it whole fails the test: the renderer processes' peak memory over the
// seeks and the export is at most 400 MB above that of the same project without the video, the
// main process grows by at most 250 MB while the file is added and indexed, the bytes
// `ord://asset/` served are under a twentieth of the file, and the video's own sound (a 440 Hz
// tone) is in the exported sound.
import { appendFileSync } from 'node:fs';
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
import { decodeAudio } from './test-videos.ts';
import { difficultyKey, runExport, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/** Where in the recording the part is, and how long it is, ms. */
const IN_POINT = (1 * 3600 + 23 * 60 + 41) * 1000;
const LENGTH = 30_000;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;
let output: string;

/** The memory (KB) of the processes of the app of `type` now (`Tab`: the renderers; `Browser`: the main process, whose threads index the files). */
async function memoryKb(type: 'Tab' | 'Browser'): Promise<number> {
  return launched.app.evaluate(
    ({ app }, wanted) =>
      app
        .getAppMetrics()
        .filter((metric) => metric.type === wanted)
        .reduce((sum, metric) => sum + metric.memory.workingSetSize, 0),
    type,
  );
}

/** Runs `task`, sampling the memory of the `type` processes as it goes; the peak, KB. */
async function peakDuring<T>(
  type: 'Tab' | 'Browser',
  task: () => Promise<T>,
): Promise<{ peak: number; result: T }> {
  let peak = await memoryKb(type);
  let running = true;
  const sampler = (async () => {
    while (running) {
      peak = Math.max(peak, await memoryKb(type));
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  })();
  try {
    const result = await task();
    return { peak: Math.max(peak, await memoryKb(type)), result };
  } finally {
    running = false;
    await sampler;
  }
}

/** The size of the component of `samples` (48 kHz) at `frequency` Hz, as the amplitude of a sine (Goertzel). */
function toneAt(samples: Float32Array, frequency: number): number {
  const coefficient = 2 * Math.cos((2 * Math.PI * frequency) / 48_000);
  let previous = 0;
  let before = 0;
  for (const sample of samples) {
    const next = sample + coefficient * previous - before;
    before = previous;
    previous = next;
  }
  const power = previous * previous + before * before - coefficient * previous * before;
  return (2 * Math.sqrt(Math.max(0, power))) / samples.length;
}

/** The bytes `ord://` served so far, by host (the main process counts them in test builds). */
async function served(): Promise<Record<string, number>> {
  return launched.app.evaluate(
    () => (globalThis as unknown as { __ordServed?: Record<string, number> }).__ordServed ?? {},
  );
}

/** Runs `job`; the file it made. */
async function exported(job: ExportJob): Promise<string> {
  const item = await runExport(page, job);
  expect(item.error).toBeNull();
  return item.fileName;
}

function withVideo(info: AssetInfo): ExportJob {
  const job = withLayout(base, (layout) => {
    const element: PlacedElement = {
      id: 'long-video',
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
      rect: { x: 0, y: 120, width: 480, height: 270 },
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
  // The recording is shown from 1:23:41, picture and sound.
  for (const track of job.timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.elementId === 'long-video') clip.media.inPoint = IN_POINT;
    }
  }
  for (const track of job.timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.kind === 'element') clip.inPoint = IN_POINT;
    }
  }
  job.output = { ...job.output, folder: output, fileNameTemplate: 'with-video' };
  return job;
}

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_COUNT_SERVED: '1' }));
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
  base.output = { folder: output, fileNameTemplate: 'long', range: null };
  // Thirty seconds of the play, with no cards.
  const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  rules.intro.playerCard = { enabled: false, duration: 1500 };
  rules.intro.beatmapCard = { enabled: false, duration: 1500 };
  rules.outro.results = { enabled: false, duration: 1500 };
  base.timeline = buildEditTimeline({
    rules,
    layout: base.look.layout,
    tracks: null,
    facts: {
      play: { start: 500, end: 500 + LENGTH, failTime: null, clockRate: 1 },
      previewTime: -1,
      songLength: 8000,
      appears: {},
    },
  });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithLocalData('a two-hour video', [LOCAL_FILES.mediaSampleManifest], () => {
  it('uses memory for the part it shows, and reads only that part of the file', async () => {
    const file = path.join(LOCAL_DIR, 'media-samples', 'long-2h.mkv');
    // The same project without the video: what the renderers use for the picture, the sound and the app.
    const without = withLayout(base, () => undefined);
    without.output = { ...without.output, folder: output, fileNameTemplate: 'without-video' };
    const reference = await peakDuring('Tab', () => exported(without));

    // Adding the file reads it in the main process's threads (its container, its index).
    const mainBefore = await memoryKb('Browser');
    await answerImportDialog(launched.app, [file]);
    const added = await peakDuring('Browser', () =>
      invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm', 'mov', 'mkv'] }),
    );
    const info = added.result;
    if (info === null) throw new Error('The dialog was cancelled');
    expect(info.type).toBe('mkv');
    expect(info.durationMs).toBeGreaterThan(7_199_000);
    // The sample is larger than the memory allowed: a reader that held the file whole would fail.
    expect(
      info.bytes,
      'make the sample again: node scripts/make-media-samples.mjs --long',
    ).toBeGreaterThan(600 * 1024 * 1024);

    // The playhead moved about the recording (frames decoded at places all over it) and then 30
    // seconds of it exported, all in one stretch whose memory is sampled. Each place costs the
    // blocks its frames and key frame are in, not a share of the file.
    const places = [10, 4000, 150_000, 301_260, 20, 400_000, 301_261, 250_000];
    const beforeSeeks = (await served()).asset ?? 0;
    let seeked = 0;
    let bytes = 0;
    const shown = await peakDuring('Tab', async () => {
      await page.evaluate(
        ([hash, order]) => window.__ordTestMedia!.frameHashes(hash as string, order as number[]),
        [info.sha256, places] as const,
      );
      seeked = ((await served()).asset ?? 0) - beforeSeeks;
      const before = (await served()).asset ?? 0;
      const name = await exported(withVideo(info));
      bytes = ((await served()).asset ?? 0) - before;
      return name;
    });
    const extraMb = (shown.peak - reference.peak) / 1024;
    const mainMb = (added.peak - mainBefore) / 1024;
    const line =
      `renderers: ${(reference.peak / 1024).toFixed(0)} MB without the video, ` +
      `${(shown.peak / 1024).toFixed(0)} MB with it (+${extraMb.toFixed(0)} MB) over the seeks and the export; ` +
      `main process +${mainMb.toFixed(0)} MB while the file is added; ` +
      `${(seeked / 1024 / 1024).toFixed(2)} MB served for ${places.length} seeks, ` +
      `${(bytes / 1024 / 1024).toFixed(2)} MB for the export of ${(info.bytes / 1024 / 1024).toFixed(0)} MB`;
    console.log(line);
    if (process.env.ORD_MEDIA_REPORT) appendFileSync(process.env.ORD_MEDIA_REPORT, `${line}\n`);
    expect(extraMb).toBeLessThan(400);
    expect(mainMb).toBeLessThan(250);
    expect(seeked).toBeLessThanOrEqual(places.length * 2 * 1024 * 1024);
    expect(bytes).toBeLessThan(info.bytes * 0.05);
    // The video's own sound is in the export: the recording is a 440 Hz tone, which the click
    // track of the song is not and the export without the video does not have.
    const sound = decodeAudio(path.join(output, shown.result));
    expect(sound.length).toBeGreaterThan(48_000 * 20);
    const tone = toneAt(sound, 440);
    const silence = toneAt(decodeAudio(path.join(output, reference.result)), 440);
    console.log(
      `440 Hz in the export: ${tone.toFixed(4)} with the video, ${silence.toFixed(4)} without`,
    );
    if (process.env.ORD_MEDIA_REPORT) {
      appendFileSync(
        process.env.ORD_MEDIA_REPORT,
        `440 Hz tone: ${tone.toFixed(4)} with the video, ${silence.toFixed(4)} without\n`,
      );
    }
    expect(tone).toBeGreaterThan(0.01);
    expect(tone).toBeGreaterThan(silence * 10);
    expect(render.errors).toEqual([]);
  }, 900_000);
});
