// End-to-end checks of what the edit time line adds to an export: several plays drawn at once
// (pictures in picture, with a group's transform), the same pixels and sound in every run, a
// range that draws the whole video's own frames, and a file that is missing: its placeholder and
// its silence, and a warning on the finished item. Auto on a synthetic map is exported through
// the render window, whose test hook keeps a hash of each frame it drew.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, ExportQueueItem } from '@ord/core';
import type { PlayfieldClip, VideoTrack } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { editTimelineOf, jobTimelineProblem, withElementClips } from './edit-timeline.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import {
  difficultyKey,
  drawnFrameHashes,
  hashDrawnFrames,
  mixedAudioHash,
  runExport,
  watchRenderWindow,
} from './export-run.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const FPS = 30;
const FRAME_MS = 1000 / FPS;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;
let videos: string;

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
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  videos = path.join(launched.tempDir, 'out');
  base = sampleExportJob();
  if (base.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  base.source = { ...base.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
  base.video = { ...base.video, width: 1280, height: 720, fps: FPS };
  base.output = { folder: videos, fileNameTemplate: 'edit', range: null };
  // A player card, the play, the results: short, with a second of the play after the card.
  base.timeline = editTimelineOf(
    {
      ...TEST_PLAN,
      keep: [{ start: 500, end: 3500 }],
      intro: {
        ...TEST_PLAN.intro,
        playerCard: { enabled: true, duration: 1500 },
        beatmapCard: { enabled: false, duration: 1500 },
      },
      outro: { ...TEST_PLAN.outro, results: { enabled: true, duration: 1500 } },
    },
    base,
  );
});

afterAll(async () => {
  await launched?.close();
});

/** A copy of the job with `plays` more plays in the corners: each a playfield clip of its own track, shrunk and moved. */
function withPlays(job: ExportJob, plays: number): ExportJob {
  const copy = structuredClone(job);
  const main = copy.timeline.video.find((track) => track.id === 'playfield')!;
  const gameplay = main.clips.find((clip): clip is PlayfieldClip => clip.kind === 'playfield')!;
  for (let k = 0; k < plays; k++) {
    const track: VideoTrack = {
      id: `pip-${k}`,
      kind: 'video',
      name: `Picture in picture ${k + 1}`,
      group: null,
      locked: false,
      disabled: false,
      transitions: [],
      clips: [
        {
          ...structuredClone(gameplay),
          id: `pip-clip-${k}`,
          // Later plays start a little later in the same part of the play, so each is its own picture.
          inPoint: gameplay.inPoint + 300 * (k + 1),
          transform: {
            ...structuredClone(gameplay.transform),
            scale: { value: 0.3, keys: [] },
            position: { value: [620 - 330 * k, -330 + 280 * k], keys: [] },
            rotation: { value: 6 * (k + 1), keys: [] },
            opacity: { value: 0.9, keys: [] },
          },
        },
      ],
    };
    copy.timeline.video.push(track);
  }
  expect(jobTimelineProblem(copy)).toBeNull();
  return copy;
}

function named(
  job: ExportJob,
  name: string,
  range: ExportJob['output']['range'] = null,
): ExportJob {
  const copy = structuredClone(job);
  copy.output = { ...copy.output, fileNameTemplate: name, range };
  return copy;
}

describeWithFfmpeg('Exporting the edit time line', () => {
  let whole: string[] = [];
  let wholeItem: ExportQueueItem;
  let pictures: ExportJob;

  it('draws three plays at once, the same pixels and sound in every run', async () => {
    pictures = withPlays(base, 2);
    const first = await runExport(page, named(pictures, 'pip-1'));
    expect(first.error).toBeNull();
    const second = await runExport(page, named(pictures, 'pip-2'));
    expect(second.error).toBeNull();
    whole = await drawnFrameHashes(page, first);
    wholeItem = first;
    expect(whole.length).toBeGreaterThan(60);
    expect(await drawnFrameHashes(page, second)).toEqual(whole);
    expect(await mixedAudioHash(page, second)).toBe(await mixedAudioHash(page, first));
    // The other plays make the picture a different one from the plain video's.
    const plain = await runExport(page, named(base, 'plain'));
    expect(plain.error).toBeNull();
    const plainHashes = await drawnFrameHashes(page, plain);
    expect(plainHashes.length).toBe(whole.length);
    const gameplayFrame = Math.round((1500 + 800) / FRAME_MS);
    expect(plainHashes[gameplayFrame]).not.toBe(whole[gameplayFrame]);
    expect(render.errors).toEqual([]);
  });

  it('draws a range as the frames of the whole video it covers, from any frame', async () => {
    // From inside the play, a few frames after a clip started: its cursor trail and the HUD's
    // animations have been running since the clip began.
    const from = 60;
    const to = 100;
    const range = { start: from * FRAME_MS, end: to * FRAME_MS };
    const item = await runExport(page, named(pictures, 'range', range));
    expect(item.error).toBeNull();
    const part = await drawnFrameHashes(page, item);
    expect(part).toHaveLength(to - from);
    expect(part).toEqual(whole.slice(from, to));
    // The audio of the range is a cut of the whole's (a different mix: the range is shorter).
    expect(await mixedAudioHash(page, item)).not.toBe(await mixedAudioHash(page, wholeItem));
    // From inside the result card, where the elements that read the result
    // instead of the replay (their run began earlier: the warm-up has to reach back to it).
    const cardFrom = Math.round((1500 + 3000) / FRAME_MS) + 15;
    expect(whole.length).toBeGreaterThan(cardFrom + 10);
    const card = await runExport(
      page,
      named(pictures, 'range-card', {
        start: cardFrom * FRAME_MS,
        end: (cardFrom + 10) * FRAME_MS,
      }),
    );
    expect(card.error).toBeNull();
    expect(await drawnFrameHashes(page, card)).toEqual(whole.slice(cardFrom, cardFrom + 10));
    // From the middle of the results card's own way out.
    const [card1] = pictures.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'scene' && clip.scene === 'results');
    expect(card1).toMatchObject({ options: { exit: 'rewind' } });
    const exitFrom = Math.round((1500 + 3000 + 720) / FRAME_MS);
    const out = await runExport(
      page,
      named(pictures, 'range-exit', {
        start: exitFrom * FRAME_MS,
        end: (exitFrom + 10) * FRAME_MS,
      }),
    );
    expect(out.error).toBeNull();
    const leaving = await drawnFrameHashes(page, out);
    expect(leaving).toEqual(whole.slice(exitFrom, exitFrom + 10));
    expect(new Set(leaving).size).toBeGreaterThan(1);
    // And from the very first frame of a clip, and with motion blur.
    const start = await runExport(
      page,
      named(pictures, 'range-start', { start: 0, end: 20 * FRAME_MS }),
    );
    expect(await drawnFrameHashes(page, start)).toEqual(whole.slice(0, 20));
    const blurred = structuredClone(pictures);
    blurred.video.motionBlur = { enabled: true, frames: 4, shutter: 1 };
    const blurWhole = await runExport(page, named(blurred, 'blur-whole'));
    const blurRange = await runExport(
      page,
      named(blurred, 'blur-range', { start: 70 * FRAME_MS, end: 80 * FRAME_MS }),
    );
    expect(await drawnFrameHashes(page, blurRange)).toEqual(
      (await drawnFrameHashes(page, blurWhole)).slice(70, 80),
    );
    expect(render.errors).toEqual([]);
  });

  it('draws a HUD clip out of step with the playfield at its own replay time', async () => {
    // Only the score is drawn (on the beatmap's picture): its picture is what its replay time says.
    const scoreOnly = (job: ExportJob): ExportJob => {
      const copy = structuredClone(job);
      for (const track of copy.timeline.video) {
        const isScore = track.clips.some(
          (clip) => clip.kind === 'element' && clip.type === 'score',
        );
        if (!isScore && track.id !== 'background') track.disabled = true;
      }
      return copy;
    };
    const plain = scoreOnly(base);
    const slipped = scoreOnly(base);
    const score = slipped.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'score');
    if (score?.kind !== 'element' || score.replay === null)
      throw new Error('The score reads no replay');
    // The score reads a second further on in the replay, and is a second shorter so that it still ends with the play.
    const slip = 1000;
    score.replay = { inPoint: score.replay.inPoint + slip };
    score.duration -= slip;
    expect(jobTimelineProblem(slipped)).toBeNull();
    const own = await drawnFrameHashes(page, await runExport(page, named(slipped, 'slipped-hud')));
    const level = await drawnFrameHashes(page, await runExport(page, named(plain, 'level-hud')));
    const first = Math.round(score.start / FRAME_MS);
    const frames = Math.round(score.duration / FRAME_MS);
    const ahead = Math.round(slip / FRAME_MS);
    expect(frames).toBeGreaterThan(20);
    // A second ahead in the replay, the score of the slipped clip is the level clip's a second
    // later; and it is not what the level clip shows at the same time (the play went on).
    let same = 0;
    for (let frame = first + 6; frame < first + frames; frame++) {
      if (own[frame] === level[frame + ahead]) same++;
    }
    expect(same, `frames equal to the level clip's ${ahead} frames later`).toBeGreaterThan(
      (frames - 6) * 0.8,
    );
    expect(own.slice(first + 6, first + frames)).not.toEqual(
      level.slice(first + 6, first + frames),
    );
    expect(render.errors).toEqual([]);
  });

  it('draws a new results card, which shows the replay, as one that shows the result', async () => {
    const shows = structuredClone(base);
    shows.video.motionBlur = { enabled: true, frames: 4, shutter: 1 };
    const without = structuredClone(shows);
    const card = without.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'scene' && clip.scene === 'results');
    if (card?.kind !== 'scene' || card.replay === undefined)
      throw new Error('The new results card shows no replay');
    delete card.replay;
    const replayed = await runExport(page, named(shows, 'card-replay'));
    const result = await runExport(page, named(without, 'card-result'));
    expect(await drawnFrameHashes(page, replayed)).toEqual(await drawnFrameHashes(page, result));
    expect(render.errors).toEqual([]);
  });

  it('exports a missing picture as a placeholder, in silence, with a warning', async () => {
    const sha256 = 'f'.repeat(64);
    const job = withElementClips(base, [
      {
        id: 'lost',
        type: 'image',
        styleId: 'builtin:image.plain',
        options: { file: sha256, fit: 'contain' },
        rect: { x: 200, y: 200, width: 640, height: 360 },
        duration: 2000,
      },
    ]);
    job.look.assets = [{ sha256, type: 'png', name: 'hand-cam-overlay.png' }];
    expect(jobTimelineProblem(job)).toBeNull();
    const first = await runExport(page, named(job, 'offline-1'));
    expect(first.error).toBeNull();
    expect(first.warnings).toEqual([
      '1 media file was missing; placeholders were drawn: hand-cam-overlay.png.',
    ]);
    const second = await runExport(page, named(job, 'offline-2'));
    const hashes = await drawnFrameHashes(page, first);
    // The placeholder is the same every time, and not nothing.
    expect(await drawnFrameHashes(page, second)).toEqual(hashes);
    const plain = await drawnFrameHashes(page, await runExport(page, named(base, 'offline-plain')));
    const at = Math.round((1500 + 500) / FRAME_MS);
    expect(hashes[at]).not.toBe(plain[at]);
    // Past the clip the video is the plain one's again.
    const after = Math.round((1500 + 2500) / FRAME_MS);
    expect(hashes[after]).toBe(plain[after]);
    expect(render.errors).toEqual([]);
  });
});
