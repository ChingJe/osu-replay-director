// End-to-end check of real exports: Auto on a synthetic map is queued from the page, the hidden
// render window draws and encodes it, and the MP4 is read back with ffprobe (length, frame
// count, size, audio) for both the built-in encoder (WebCodecs) and ffmpeg (libx264). The same
// short job with motion blur and transitions is then exported twice with ffmpeg, and every
// decoded frame of the two files must be the same (`framemd5`). Last, the other transitions
// (fade, fast-forward, time skip card) and a replay that fails (its failure effect and card)
// are exported; frames of them are written as PNGs to `test-results/e2e/render-export`
// (`ORD_EXPORT_FRAMES_DIR` names another folder). A running export is cancelled, too.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_TRANSITION } from '@ord/core';
import type {
  ExportJob,
  ExportQueueItem,
  ExportQueueState,
  ProgramSettings,
  ReplayInfo,
} from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osrFile } from '../test-support/osr.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import {
  difficultyKey,
  exportEnd,
  extractFrame,
  invoke,
  frameHashes,
  probe,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticBeatmapMd5 } from './synthetic-replay.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
/** The same map with the highest HP drain, which a replay that never clicks fails. */
const HARD_DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Drain].osu';
const HARD_OSU = syntheticOsuFile('click.wav', 'Drain', 10);

const framesDir = process.env.ORD_EXPORT_FRAMES_DIR
  ? path.resolve(process.env.ORD_EXPORT_FRAMES_DIR)
  : path.join(screenshotDir, 'render-export');

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let job: ExportJob;
let videos: string;

/** A player card, two segments joined by a crossfade, and the results. */
const PROGRAM: ProgramSettings = {
  segments: [
    { start: 500, end: 3000, transition: { ...DEFAULT_TRANSITION, kind: 'crossfade' } },
    { start: 4400, end: 6800, transition: { ...DEFAULT_TRANSITION } },
  ],
  hudContinuity: 'continue',
  intro: {
    playerCard: { enabled: true, durationMs: 2000 },
    beatmapCard: { enabled: false, durationMs: 2000 },
    music: 'preview',
  },
  outro: { results: { enabled: true, durationMs: 2000 }, music: 'continue' },
  failure: {
    style: 'freeze',
    effectMs: 1500,
    showCard: true,
    cardMs: 2000,
    continueToOutro: false,
  },
};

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
      { name: HARD_DIFFICULTY, data: HARD_OSU },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  // A replay that never clicks: it misses until it fails.
  const replay = path.join(launched.tempDir, 'picked', 'fails.osr');
  await writeFile(
    replay,
    osrFile({
      beatmapMd5: syntheticBeatmapMd5(HARD_OSU),
      playerName: 'Synthetic Player',
      counts: { miss: 3 },
      frames: Array.from({ length: 300 }, (_, i) => ({ time: i * 25, x: 40, y: 40, buttons: 0 })),
      stableStartFrames: true,
    }),
  );
  await answerImportDialog(launched.app, [archive, replay]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  videos = path.join(launched.tempDir, 'out');
  job = sampleExportJob();
  if (job.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  job.source = { ...job.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
  job.look.skinId = 'builtin:clean';
  job.program = PROGRAM;
  job.video = { ...job.video, width: 1280, height: 720, fps: 30 };
  job.output = { folder: videos, fileNameTemplate: 'video' };
});

afterAll(async () => {
  await launched?.close();
});

/** The job with `change` made to a copy. */
function variant(change: (copy: ExportJob) => void): ExportJob {
  const copy = structuredClone(job);
  change(copy);
  return copy;
}

describeWithFfmpeg('Exporting real videos', () => {
  it('exports with the built-in encoder', async () => {
    const item = await runExport(
      page,
      variant((copy) => (copy.output.fileNameTemplate = 'webcodecs')),
    );
    expect(item.error).toBeNull();
    expect(item.state).toBe('done');
    const probed = probe(videoFile(videos, item));
    const frames = item.progress?.frames ?? 0;
    expect(frames).toBeGreaterThan(0);
    expect(probed.video).toMatchObject({ codec: 'h264', width: 1280, height: 720, frames });
    expect(probed.audio).toMatchObject({ codec: 'opus', sampleRate: 48_000, channels: 2 });
    // The sound lasts as long as the pictures, to within a frame.
    expect(Math.abs(probed.audio!.durationSeconds - frames / 30)).toBeLessThanOrEqual(1 / 30);
    expect(render.errors).toEqual([]);
  });

  it('exports with ffmpeg', async () => {
    const item = await runExport(
      page,
      variant((copy) => {
        copy.output.fileNameTemplate = 'ffmpeg';
        copy.video.encoder = { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 };
      }),
    );
    expect(item.error).toBeNull();
    const probed = probe(videoFile(videos, item));
    const frames = item.progress?.frames ?? 0;
    expect(probed.video).toMatchObject({ codec: 'h264', width: 1280, height: 720, frames });
    expect(probed.audio).toMatchObject({ codec: 'aac', sampleRate: 48_000, channels: 2 });
    // The sound lasts as long as the pictures, to within a frame.
    expect(Math.abs(probed.audio!.durationSeconds - frames / 30)).toBeLessThanOrEqual(1 / 30);
    expect(render.errors).toEqual([]);
  });

  it('draws the same frames every time', async () => {
    const short = (name: string) =>
      variant((copy) => {
        copy.output.fileNameTemplate = name;
        copy.video = {
          ...copy.video,
          width: 1280,
          height: 720,
          fps: 30,
          motionBlur: { enabled: true, frames: 4, shutter: 1 },
          encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
        };
        copy.program = {
          ...copy.program,
          intro: { ...copy.program.intro, playerCard: { enabled: false, durationMs: 2000 } },
          outro: { ...copy.program.outro, results: { enabled: false, durationMs: 2000 } },
          segments: [
            { start: 1800, end: 2700, transition: { ...DEFAULT_TRANSITION, kind: 'crossfade' } },
            { start: 2900, end: 3800, transition: { ...DEFAULT_TRANSITION, kind: 'fade' } },
            { start: 4500, end: 5200, transition: { ...DEFAULT_TRANSITION } },
          ],
        };
      });
    const first = await runExport(page, short('first'));
    const second = await runExport(page, short('second'));
    expect([first.error, second.error]).toEqual([null, null]);
    const a = frameHashes(videoFile(videos, first));
    const b = frameHashes(videoFile(videos, second));
    expect(a.length).toBe(first.progress?.frames);
    expect(a.length).toBeGreaterThan(30);
    expect(b).toEqual(a);
    // Not one picture over and over: the frames differ from each other.
    expect(new Set(a).size).toBeGreaterThan(a.length / 2);
    expect(render.errors).toEqual([]);
    console.info(render.log.filter((line) => line.startsWith('Drew')).join('\n'));
  });

  it('exports the other transitions and a failed replay', async () => {
    const transitions = await runExport(
      page,
      variant((copy) => {
        copy.output.fileNameTemplate = 'transitions';
        copy.program = {
          ...copy.program,
          intro: { ...copy.program.intro, playerCard: { enabled: false, durationMs: 2000 } },
          outro: { ...copy.program.outro, results: { enabled: false, durationMs: 2000 } },
          segments: [
            {
              start: 500,
              end: 1400,
              transition: { ...DEFAULT_TRANSITION, kind: 'fastForward', speed: 8 },
            },
            { start: 3000, end: 3500, transition: { ...DEFAULT_TRANSITION, kind: 'card' } },
            { start: 4600, end: 5100, transition: { ...DEFAULT_TRANSITION, kind: 'fade' } },
            { start: 5400, end: 6200, transition: { ...DEFAULT_TRANSITION } },
          ],
        };
      }),
    );
    expect(transitions.error).toBeNull();
    const replays = await invoke<ReplayInfo[]>(page, 'library.listReplays', {});
    const fails = replays.find((replay) => replay.playerName === 'Synthetic Player');
    if (!fails) throw new Error('The failing replay was not imported');
    const failed = await runExport(
      page,
      variant((copy) => {
        copy.output.fileNameTemplate = 'failed';
        copy.source = {
          kind: 'replay',
          replayId: fails.id,
          beatmap: { setId: copy.source.beatmap.setId, md5: syntheticBeatmapMd5(HARD_OSU) },
        };
        copy.program = { ...copy.program, segments: [] };
      }),
    );
    expect(failed.error).toBeNull();
    await mkdir(framesDir, { recursive: true });
    for (const [item, seconds] of [
      [transitions, [1.05, 1.2, 2.4, 4.0]],
      [failed, [2.5, 3.6, 4.3, 6.5]],
    ] as const) {
      const file = videoFile(videos, item);
      expect(probe(file).video?.frames).toBe(item.progress?.frames);
      for (const at of seconds) {
        extractFrame(
          file,
          at,
          path.join(framesDir, `${item.fileName.replace('.mp4', '')}-${at}s.png`),
        );
      }
    }
    expect(render.errors).toEqual([]);
  });

  it('lets each window call only its own channels', async () => {
    const untrusted = { ok: false, error: { code: 'BAD_REQUEST', message: 'Untrusted sender.' } };
    const call = (target: Page, channel: string, request: unknown) =>
      target.evaluate(
        ([name, body]) =>
          (
            window as unknown as {
              ord: { invoke: (channel: string, request: unknown) => Promise<unknown> };
            }
          ).ord.invoke(name as string, body),
        [channel, request] as const,
      );
    // The main window may not take the render window's work.
    expect(await call(page, 'exportWorker.next', {})).toEqual(untrusted);
    // A job keeps the render window open meanwhile.
    const queued = await invoke<ExportQueueItem>(page, 'export.enqueue', {
      job: variant((copy) => {
        copy.output.fileNameTemplate = 'gate';
        copy.video.motionBlur = { enabled: true, frames: 16, shutter: 1 };
      }),
    });
    let renderPage: Page | undefined;
    for (let i = 0; i < 300 && !renderPage; i++) {
      renderPage = launched.app.windows().find((window) => window.url().includes('#export'));
      if (!renderPage) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!renderPage) throw new Error('No render window opened');
    // The render window may read what its jobs need, and nothing else.
    expect(await call(renderPage, 'library.delete', { items: [] })).toEqual(untrusted);
    expect(await call(renderPage, 'library.listBeatmapSets', {})).toMatchObject({ ok: true });
    await invoke(page, 'export.cancel', { id: queued.id });
    expect((await exportEnd(page, queued.id)).state).toBe('cancelled');
    expect(render.errors).toEqual([]);
  });

  it('stops a running export when it is cancelled and leaves no file', async () => {
    const queued = await invoke<ExportQueueItem>(page, 'export.enqueue', {
      job: variant((copy) => {
        copy.output.fileNameTemplate = 'cancelled';
        copy.video.motionBlur = { enabled: true, frames: 16, shutter: 1 };
      }),
    });
    const stateOf = async () =>
      (await invoke<ExportQueueState>(page, 'export.queue', {})).items.find(
        (item) => item.id === queued.id,
      );
    // Cancelled while it draws its frames.
    for (let i = 0; i < 600; i++) {
      const item = await stateOf();
      if (item?.state === 'running' && item.progress?.phase === 'video') break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect((await stateOf())?.progress?.phase).toBe('video');
    await invoke(page, 'export.cancel', { id: queued.id });
    for (let i = 0; i < 300 && (await stateOf())?.state !== 'cancelled'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect((await stateOf())?.state).toBe('cancelled');
    expect((await readdir(videos)).filter((name) => name.startsWith('cancelled'))).toEqual([]);
    // The render window takes the next job as before.
    const after = await runExport(
      page,
      variant((copy) => {
        copy.output.fileNameTemplate = 'after-cancel';
        copy.program = { ...copy.program, segments: [copy.program.segments[1]!] };
      }),
    );
    expect(after.error).toBeNull();
    expect(render.errors).toEqual([]);
  });

  it("exports the player's segments and hidden HUD from the export dialog", async () => {
    // Short export defaults: no cards, 720p at 30 fps, into the test's folder.
    await page.evaluate(
      ([video, folder, failure]) => {
        const stored = JSON.parse(localStorage.getItem('ord.prefs') ?? '{}');
        stored.export = {
          ...stored.export,
          video,
          output: { folder, fileNameTemplate: 'player-segments' },
          program: {
            hudContinuity: 'continue',
            intro: {
              playerCard: { enabled: false, durationMs: 2000 },
              beatmapCard: { enabled: false, durationMs: 2000 },
              music: 'preview',
            },
            outro: { results: { enabled: false, durationMs: 2000 }, music: 'continue' },
            failure,
          },
        };
        localStorage.setItem('ord.prefs', JSON.stringify(stored));
      },
      [
        { ...job.video, motionBlur: { ...job.video.motionBlur, enabled: false } },
        videos,
        job.program.failure,
      ] as const,
    );
    // The page keeps its prefs while it runs: it reads them again when it loads.
    await page.reload();
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click(`[data-difficulty="${DIFFICULTY}"]`);
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const { range } = await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    // One segment set with I and O, the HUD across cuts hidden, and the HUD hidden (H).
    await page.keyboard.press('KeyT');
    await page.waitForSelector('.playback[data-segments]');
    await page.click('[data-switch="segment-snap"]');
    await clickTimeline(page, 1500, range);
    await page.keyboard.press('KeyI');
    await clickTimeline(page, 4500, range);
    await page.keyboard.press('KeyO');
    await page.waitForSelector('.seg-box[data-segment="0"]');
    await page.click('[data-hud="hide"]');
    await page.keyboard.press('KeyH');
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke<ExportQueueState>(page, 'export.queue', {})).items.find(
      (item) => item.job.output.fileNameTemplate === 'player-segments',
    );
    if (!queued) throw new Error('The dialog did not queue the job with the stored defaults');
    const item = await exportEnd(page, queued.id);
    expect(item.error).toBeNull();

    const [segment] = item.job.program.segments;
    expect(item.job.program.segments).toHaveLength(1);
    expect(segment!.start).toBeGreaterThan(1300);
    expect(segment!.end).toBeLessThan(4700);
    expect(item.job.program.hudContinuity).toBe('hide');
    expect(item.job.look.elements.combo).toEqual({ visible: false });
    expect(item.job.look.elements.pp).toEqual({ visible: false });
    // The video is the segment alone (no cards, a single part), to within a frame.
    const probed = probe(videoFile(videos, item));
    const frames = item.progress?.frames ?? 0;
    expect(probed.video?.frames).toBe(frames);
    expect(Math.abs(frames / 30 - (segment!.end - segment!.start) / 1000)).toBeLessThanOrEqual(
      1 / 30,
    );
    expect(render.errors).toEqual([]);
    await page.keyboard.press('Escape');
  });
});
