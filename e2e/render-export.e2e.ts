// End-to-end check of real exports: Auto on a synthetic map is queued from the page, the hidden
// render window draws and encodes it, and the MP4 is read back with ffprobe (length, frame
// count, size, audio) for both the built-in encoder (WebCodecs) and ffmpeg (libx264), and the
// pixels the two drew (read back before encoding) must be the same in every frame. A longer
// 1080p export with ffmpeg checks that the frames do not pile up in the main process on their way
// to ffmpeg. The same short job with motion blur is then exported twice with ffmpeg, and the
// pixels drawn must be the same in every frame. Last, cuts between parts and a replay that fails
// (its failure effect and results) are exported; frames of them are written as PNGs to
// `test-results/e2e/render-export` (`ORD_EXPORT_FRAMES_DIR` names another folder). A layout that moves, scales, turns and hides
// elements is exported and compared with the default one, region by region. A running export is
// cancelled, too.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import type { PlayFacts } from '@ord/core/edit';
import { SYNTHETIC_FACTS, editTimelineOf, syntheticFacts } from './edit-timeline.ts';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osrFile } from '../test-support/osr.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import {
  difficultyKey,
  drawnFrameHashes,
  hashDrawnFrames,
  exportedExtent,
  exportEnd,
  exportFramesDir,
  extractFrame,
  frameHashes,
  greyFrame,
  probe,
  queuedJob,
  regionDifference,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { answerImportDialog, invoke, invokeResult, launchApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticBeatmapMd5 } from './synthetic-replay.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';
import type { TimelinePlan } from '../test-support/timeline-plan.ts';
import { savedProject } from './saved.ts';
import { rulerBox } from './timeline-parts.ts';
import { settledBox } from './layout.ts';
import { sampleEvery, untilValue } from './timing.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
/** The same map with the highest HP drain, which a replay that never clicks fails. */
const HARD_DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Drain].osu';
const HARD_OSU = syntheticOsuFile('click.wav', 'Drain', 10);

const framesDir = exportFramesDir('render-export');

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let job: ExportJob;
let videos: string;
/** The pixels drawn by the export with the built-in encoder (`PROGRAM`), frame by frame. */
let builtInDrawn: string[] = [];

/** A player card, two segments cut one after the other, and the results. */
const PROGRAM: TimelinePlan = {
  ...TEST_PLAN,
  keep: [
    { start: 500, end: 3000 },
    { start: 4400, end: 6800 },
  ],
  intro: {
    playerCard: { enabled: true, duration: 2000 },
    beatmapCard: { enabled: false, duration: 2000 },
    music: 'preview',
  },
  outro: { results: { enabled: true, duration: 2000 }, music: 'continue' },
};

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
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
  job.video = { ...job.video, width: 1280, height: 720, fps: 30 };
  job.timeline = editTimelineOf(PROGRAM, job);
  job.output = { folder: videos, fileNameTemplate: 'video', range: null };
});

afterAll(async () => {
  await launched?.close();
});

/** A copy of the job that also holds the `program` and the play's `facts` its time line is made from. */
type Variation = ExportJob & { program: TimelinePlan; facts: PlayFacts };

/** The job with `change` made to a copy; its time line is made from the copy's `program` and `facts`. */
function variant(change: (copy: Variation) => void): ExportJob {
  const copy: Variation = {
    ...structuredClone(job),
    program: structuredClone(PROGRAM),
    facts: SYNTHETIC_FACTS,
  };
  change(copy);
  const { program, facts, ...made } = copy;
  return { ...made, timeline: editTimelineOf(program, made, facts) };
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
    builtInDrawn = await drawnFrameHashes(page, item);
    expect(builtInDrawn.length).toBe(frames);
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
    // The same job, another encoder: the cards and the results are drawn the same,
    // pixel for pixel, in every frame.
    const drawn = await drawnFrameHashes(page, item);
    expect(builtInDrawn.length).toBe(frames);
    expect(drawn).toEqual(builtInDrawn);
    expect(new Set(drawn).size).toBeGreaterThan(frames / 2);
    expect(render.errors).toEqual([]);
  });

  it('keeps the main process’s memory bounded while ffmpeg encodes', async () => {
    // Each 1080p frame (8 MB) passes through the main process on its way to ffmpeg; 300 of them
    // are 2.4 GB, which must not pile up there.
    const megabytes = () =>
      launched.app.evaluate(() => Math.round(process.memoryUsage().external / 2 ** 20));
    const baseline = await megabytes();
    const queued = await invoke(page, 'export.enqueue', {
      job: variant((copy) => {
        copy.output.fileNameTemplate = 'memory';
        copy.video = {
          ...copy.video,
          width: 1920,
          height: 1080,
          fps: 60,
          encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
        };
        copy.program = {
          ...copy.program,
          intro: { ...copy.program.intro, playerCard: { enabled: false, duration: 2000 } },
          outro: { ...copy.program.outro, results: { enabled: false, duration: 2000 } },
          keep: [{ start: 500, end: 5500 }],
        };
      }),
    });
    let ended = false;
    const ending = exportEnd(page, queued.id).finally(() => {
      ended = true;
    });
    let peak = baseline;
    while (!ended) {
      peak = Math.max(peak, await megabytes());
      await sampleEvery(200);
    }
    const item = await ending;
    expect(item.error).toBeNull();
    expect(item.progress?.frames).toBeGreaterThanOrEqual(300);
    console.info(`Main process: ${baseline} MB outside the heap at first, ${peak} MB at most`);
    // A few dozen frames waiting for the garbage collector, not hundreds.
    expect(peak - baseline).toBeLessThan(400);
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
          intro: { ...copy.program.intro, playerCard: { enabled: false, duration: 2000 } },
          outro: { ...copy.program.outro, results: { enabled: false, duration: 2000 } },
          keep: [
            { start: 1800, end: 2700 },
            { start: 2900, end: 3800 },
            { start: 4500, end: 5200 },
          ],
        };
      });
    const first = await runExport(page, short('first'));
    const second = await runExport(page, short('second'));
    expect([first.error, second.error]).toEqual([null, null]);
    // The pictures drawn, read back before encoding: x264 with a peak bitrate (VBV) on several
    // threads may encode the same pictures differently from run to run.
    const drawn = await drawnFrameHashes(page, first);
    expect(drawn.length).toBe(first.progress?.frames);
    expect(drawn.length).toBeGreaterThan(30);
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);
    // Not one picture over and over: the frames differ from each other.
    expect(new Set(drawn).size).toBeGreaterThan(drawn.length / 2);
    // Every frame is in the file.
    expect(frameHashes(videoFile(videos, first))).toHaveLength(drawn.length);
    expect(render.errors).toEqual([]);
    console.info(render.log.filter((line) => line.startsWith('Drew')).join('\n'));
  });

  it('draws the same frames whatever number of frames the settings let be on their way to ffmpeg, and encodes with the threads chosen', async () => {
    const short = (name: string) =>
      variant((copy) => {
        copy.output.fileNameTemplate = name;
        copy.video = {
          ...copy.video,
          encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
        };
        copy.program = {
          ...copy.program,
          intro: { ...copy.program.intro, playerCard: { enabled: false, duration: 2000 } },
          outro: { ...copy.program.outro, results: { enabled: false, duration: 2000 } },
          keep: [{ start: 1800, end: 3000 }],
        };
      });
    const exported: { drawn: string[]; frames: number | undefined }[] = [];
    // The second job also limits ffmpeg's encoder to 4 threads; the first leaves it automatic.
    for (const [limit, threads] of [
      [1, 0],
      [8, 4],
    ] as const) {
      // The render window reads the settings again for every job: no restart is needed.
      await invoke(page, 'settings.writeMachine', {
        settings: { performance: { ffmpegFramesInFlight: limit, ffmpegThreads: threads } },
      });
      render.log.splice(0);
      const item = await runExport(page, short(`in-flight-${limit}`));
      expect(item.error).toBeNull();
      expect(render.log).toContainEqual(
        expect.stringContaining(
          `, ${limit} in flight, threads ${threads > 0 ? threads : 'automatic'}.`,
        ),
      );
      exported.push({
        drawn: await drawnFrameHashes(page, item),
        frames: probe(videoFile(videos, item)).video?.frames,
      });
    }
    // The frames the pipeline carries are the same however many are in flight: the pictures
    // drawn, and the frames the files hold. (The files themselves are not compared byte for
    // byte: x264 on several threads encodes the same pictures differently from run to run.)
    expect(exported[0]!.drawn.length).toBeGreaterThan(20);
    expect(exported[1]!.drawn).toEqual(exported[0]!.drawn);
    expect(exported[0]!.frames).toBe(exported[0]!.drawn.length);
    expect(exported[1]!.frames).toBe(exported[0]!.frames);
    expect(render.errors).toEqual([]);
  });

  it('exports cuts between parts and a failed replay', async () => {
    const cuts = await runExport(
      page,
      variant((copy) => {
        copy.output.fileNameTemplate = 'cuts';
        copy.program = {
          ...copy.program,
          intro: { ...copy.program.intro, playerCard: { enabled: false, duration: 2000 } },
          outro: { ...copy.program.outro, results: { enabled: false, duration: 2000 } },
          keep: [
            {
              start: 500,
              end: 1400,
            },
            { start: 3000, end: 3500 },
            { start: 4600, end: 5100 },
            { start: 5400, end: 6200 },
          ],
        };
      }),
    );
    expect(cuts.error).toBeNull();
    const replays = await invoke(page, 'library.listReplays', {});
    const fails = replays.find((replay) => replay.playerName === 'Synthetic Player');
    if (!fails) throw new Error('The failing replay was not imported');
    const failing = (copy: Variation): void => {
      copy.source = {
        kind: 'replay',
        replayId: fails.id,
        beatmap: { setId: copy.source.beatmap.setId, md5: syntheticBeatmapMd5(HARD_OSU) },
        utcOffset: null,
        skipIntro: copy.source.skipIntro,
      };
    };
    // When it fails is what the engine finds: a short export of it says.
    const probed = await runExport(
      page,
      variant((copy) => {
        failing(copy);
        copy.output.fileNameTemplate = 'fail-probe';
        copy.program = { ...copy.program, keep: [{ ...PROGRAM.keep[0]!, end: 1000 }] };
      }),
    );
    expect(probed.error).toBeNull();
    const { failTime } = await exportedExtent(page, probed);
    expect(failTime).not.toBeNull();
    const failed = await runExport(
      page,
      variant((copy) => {
        failing(copy);
        copy.output.fileNameTemplate = 'failed';
        copy.facts = syntheticFacts({ failTime });
        copy.program = { ...copy.program, keep: [] };
      }),
    );
    expect(failed.error).toBeNull();
    await mkdir(framesDir, { recursive: true });
    for (const [item, seconds] of [
      [cuts, [1.05, 1.2, 2.4, 4.0]],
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

  it('draws the elements as the layout places them', async () => {
    // A short part of the play, no cards, near-lossless so that only what is drawn differs.
    const plain = variant((copy) => {
      copy.output.fileNameTemplate = 'layout-default';
      copy.video = {
        ...copy.video,
        quality: 'archive',
        encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
      };
      copy.program = {
        ...copy.program,
        intro: { ...copy.program.intro, playerCard: { enabled: false, duration: 2000 } },
        outro: { ...copy.program.outro, results: { enabled: false, duration: 2000 } },
        keep: [{ start: 2000, end: 2600 }],
      };
    });
    const edited = structuredClone(plain);
    edited.output.fileNameTemplate = 'layout-edited';
    // The clips of an element type: where it shows and how is the clip's.
    const clipsOf = (type: string) =>
      edited.timeline.video.flatMap((track) =>
        track.clips.filter((clip) => clip.kind === 'element' && clip.type === type),
      );
    // The judgement counts (200 x 132) half as large again, turned a quarter, at the left; the
    // skin's score gone.
    for (const clip of clipsOf('judgements')) {
      clip.transform.rect = { x: 40, y: 600, width: 300, height: 198 };
      clip.transform.rotation = { value: 90, keys: [] };
    }
    expect(clipsOf('judgements').length).toBeGreaterThan(0);
    for (const track of edited.timeline.video) {
      track.clips = track.clips.filter((clip) => clip.kind !== 'element' || clip.type !== 'score');
    }
    const [before, after] = [await runExport(page, plain), await runExport(page, edited)];
    expect([before.error, after.error]).toEqual([null, null]);
    const a = greyFrame(videoFile(videos, before), 0.3);
    const b = greyFrame(videoFile(videos, after), 0.3);
    // Rectangles of the 1920x1080 reference frame, in the 1280x720 video's pixels.
    const region = (x: number, y: number, width: number, height: number) => ({
      x: Math.round((x * 2) / 3),
      y: Math.round((y * 2) / 3),
      width: Math.round((width * 2) / 3),
      height: Math.round((height * 2) / 3),
    });
    const differs = (x: number, y: number, width: number, height: number) =>
      regionDifference(a, b, 1280, region(x, y, width, height));
    // Gone from the top right corner and from the counts' own place…
    expect(differs(1500, 0, 410, 60)).toBeGreaterThan(4);
    expect(differs(1590, 394, 200, 132)).toBeGreaterThan(4);
    // …and drawn turned at the left: its counts (the right end of its rows) at the bottom of
    // the turned box, below where it would end at its own size.
    expect(differs(91, 549, 198, 300)).toBeGreaterThan(4);
    expect(differs(100, 805, 180, 44)).toBeGreaterThan(2);
    // The rest of the frame is the same.
    expect(differs(1600, 600, 300, 300)).toBeLessThan(1);
    expect(render.errors).toEqual([]);
  });

  it('lets each window call only its own channels', async () => {
    const untrusted = { ok: false, error: { code: 'INVALID_CALL', message: 'Untrusted sender.' } };
    // The main window may not take the render window's work.
    expect(await invokeResult(page, 'exportWorker.next', {})).toEqual(untrusted);
    // A job keeps the render window open meanwhile.
    const queued = await invoke(page, 'export.enqueue', {
      job: variant((copy) => {
        copy.output.fileNameTemplate = 'gate';
        copy.video.motionBlur = { enabled: true, frames: 16, shutter: 1 };
      }),
    });
    const renderPage = await untilValue(
      async () => launched.app.windows().find((window) => window.url().includes('/export.html')),
      (window) => window !== undefined,
      { timeoutMs: 30_000, intervalMs: 100 },
    ).then((window) => window!);
    // The render window may read what its jobs need, and nothing else.
    expect(await invokeResult(renderPage, 'library.delete', { items: [] })).toEqual(untrusted);
    expect(await invokeResult(renderPage, 'library.listBeatmapSets', {})).toMatchObject({
      ok: true,
    });
    await invoke(page, 'export.cancel', { id: queued.id });
    expect((await exportEnd(page, queued.id)).state).toBe('cancelled');
    expect(render.errors).toEqual([]);
  });

  it('stops a running export when it is cancelled and leaves no file', async () => {
    const queued = await invoke(page, 'export.enqueue', {
      job: variant((copy) => {
        copy.output.fileNameTemplate = 'cancelled';
        copy.video.motionBlur = { enabled: true, frames: 16, shutter: 1 };
      }),
    });
    const stateOf = async () =>
      (await invoke(page, 'export.queue', {})).items.find((item) => item.id === queued.id);
    // Cancelled while it draws its frames.
    await untilValue(
      stateOf,
      (item) => item?.state === 'running' && item.progress?.phase === 'video',
      {
        timeoutMs: 60_000,
        intervalMs: 100,
      },
    ).catch(() => undefined);
    expect((await stateOf())?.progress?.phase).toBe('video');
    await invoke(page, 'export.cancel', { id: queued.id });
    await untilValue(stateOf, (item) => item?.state === 'cancelled', {
      timeoutMs: 30_000,
      intervalMs: 100,
    }).catch(() => undefined);
    expect((await stateOf())?.state).toBe('cancelled');
    expect((await readdir(videos)).filter((name) => name.startsWith('cancelled'))).toEqual([]);
    // The render window takes the next job as before.
    const after = await runExport(
      page,
      variant((copy) => {
        copy.output.fileNameTemplate = 'after-cancel';
        copy.program = { ...copy.program, keep: [copy.program.keep[1]!] };
      }),
    );
    expect(after.error).toBeNull();
    expect(render.errors).toEqual([]);
  });

  it("exports the studio's playfield clip and hidden HUD from the export dialog", async () => {
    // Short export defaults: 720p at 30 fps, into the test's folder. The cards are taken off the
    // project in the studio below: the settings no longer switch them off.
    const video = { ...job.video, motionBlur: { ...job.video.motionBlur, enabled: false } };
    // The encoder and the output folder are the computer's; the rest goes with the user.
    const { encoder, ...portableVideo } = video;
    await invoke(page, 'settings.writePortable', {
      settings: {
        export: {
          video: portableVideo,
          output: { fileNameTemplate: 'player-segments' },
          timeline: { intro: { music: 'preview' } },
        },
      },
    });
    await invoke(page, 'settings.writeMachine', {
      settings: { export: { video: { encoder }, output: { folder: videos } } },
    });
    // The page reads its settings when it loads.
    await page.reload();
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click(`[data-difficulty="${DIFFICULTY}"]`);
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const { range } = await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    // One playfield clip trimmed from its edges in the studio, then the HUD hidden in the player (H), which the video does not follow. The player's own timeline moves the playhead while the studio is closed.
    await clickTimeline(page, 1500, range);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.click('[data-studio="snap"]');
    // The play's clip, trimmed from its edges on the timeline to 1.5 s and 4.5 s of the beatmap,
    // and the background clip under it to the same video times (it is a clip of its own).
    const trimEdge = async (edge: 'start' | 'end', time: number): Promise<void> => {
      const play = (await savedProject(page)).project.timeline.video
        .flatMap((track) => track.clips)
        .find((entry) => entry.kind === 'playfield')! as unknown as {
        start: number;
        inPoint: number;
      };
      await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
      const ruler = await rulerBox(page);
      const scale = Number(
        await page.locator('[data-studio="lanes"]').getAttribute('data-px-per-ms'),
      );
      const toX = ruler.x + (play.start + (time - play.inPoint)) * scale;
      for (const [lane, kind] of [
        ['playfield', 'playfield'],
        ['background', 'background'],
      ] as const) {
        const handleLocator = page
          .locator(`[data-lane="${lane}"] [data-kind="${kind}"] [data-edge="${edge}"]`)
          .first();
        // The lanes scroll: with the window's size and scrollbar on Windows the bottom lane
        // (Background) lies under the timeline's own scroll area until it is scrolled into view.
        const handle = await settledBox(handleLocator);
        const clipBox = await settledBox(
          page.locator(`[data-lane="${lane}"] [data-kind="${kind}"]`).first(),
        );
        // The edge moves by what the pointer does from the handle's middle, which lies inside the
        // clip by a distance that differs from lane to lane (a fade on the edge changes it).
        const centre = handle.x + handle.width / 2;
        const inside = edge === 'start' ? centre - clipBox.x : clipBox.x + clipBox.width - centre;
        await page.mouse.move(centre, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(
          edge === 'start' ? toX + inside : toX - inside,
          handle.y + handle.height / 2,
          { steps: 8 },
        );
        await page.mouse.up();
      }
    };
    // The cards are deleted from the cards track, so that the video is the clip alone.
    const cards = page.locator('[data-lane="cards"] [data-kind="scene"]');
    while ((await cards.count()) > 0) {
      const left = await cards.count();
      await cards.first().click();
      await page.keyboard.press('Delete');
      await page.waitForFunction(
        (count) =>
          document.querySelectorAll('[data-lane="cards"] [data-kind="scene"]').length < count,
        left,
      );
    }
    await trimEdge('start', 1500);
    await trimEdge('end', 4500);
    // The time before the trimmed clips is closed up, so that the video is the clip alone.
    for (const lane of ['playfield', 'background']) {
      await page.locator(`[data-lane="${lane}"] [data-gap]`).first().dblclick();
      await page.keyboard.press('Delete');
      await page.waitForFunction(
        (id) => document.querySelectorAll(`[data-lane="${id}"] [data-gap]`).length === 0,
        lane,
      );
    }
    // The elements' tracks are switched off with their eyes (a group's row has one for its
    // members), so that the video is the clip alone.
    const { timeline } = (await savedProject(page)).project;
    const onlyElements = (clips: readonly { kind: string }[]): boolean =>
      clips.length > 0 && clips.every((clip) => clip.kind === 'element');
    for (const group of timeline.groups) {
      const members = timeline.video.filter((track) => track.group === group.id);
      if (members.length > 0 && members.every((track) => onlyElements(track.clips))) {
        await page.click(`[data-act="group-hide"][data-group="${group.id}"]`);
      }
    }
    for (const track of timeline.video) {
      if (track.group === null && onlyElements(track.clips)) {
        await page.click(`[data-act="hide"][data-track="${track.id}"]`);
      }
    }
    // The HUD hidden in the player does not reach the video: it is the project that is exported.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('KeyH');
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke(page, 'export.queue', {})).items.find(
      (item) => 'job' in item && item.job.output.fileNameTemplate === 'player-segments',
    );
    if (!queued) throw new Error('The dialog did not queue the job with the stored defaults');
    const item = await exportEnd(page, queued.id);
    const queuedWith = queuedJob(queued);
    expect(item.error).toBeNull();

    // The queue holds the job the studio's project makes: its time line has the clip and the
    // elements' tracks are off.
    const kept = queuedWith.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'playfield');
    expect(kept).toHaveLength(1);
    const segment = { start: kept[0]!.inPoint, end: kept[0]!.outPoint };
    expect(segment.start).toBeGreaterThan(1300);
    expect(segment.end).toBeLessThan(4700);
    const drawn = queuedWith.timeline.video.flatMap((track) =>
      track.disabled ? [] : track.clips.filter((clip) => clip.kind === 'element' && !clip.disabled),
    );
    expect(drawn).toEqual([]);
    // The video is the segment alone (no cards, a single part), to within a frame.
    const probed = probe(videoFile(videos, item));
    const frames = item.progress?.frames ?? 0;
    expect(probed.video?.frames).toBe(frames);
    expect(Math.abs(frames / 30 - (segment.end - segment.start) / 1000)).toBeLessThanOrEqual(
      1 / 30,
    );
    expect(render.errors).toEqual([]);
    await page.keyboard.press('Escape');
  });
});
