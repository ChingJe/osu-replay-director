// End-to-end check of the built-in presets' styles in real exports: the synthetic replay is
// exported in every built-in preset, with the intro cards and the results, with
// the pp channels and the osu! API answered by made-up data (see fake-online.ts), and every element
// and scene must be drawn in the style its preset names (the export reports no style warnings),
// and one of them exported again draws the same pixels. A card of a pack that shows a file of the
// library draws it.
// When the run saves pictures, a frame of each part is written as a PNG to
// `test-results/e2e/layout-preset-export`, or to the folder `ORD_EXPORT_FRAMES_DIR` names.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  REFERENCE_FRAMES,
  applyBuiltinLayoutPreset,
} from '@ord/core';
import type { ExportJob, ExportQueueItem } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { solidPng } from '../test-support/images.ts';
import { editTimelineOf, longPlayFacts } from './edit-timeline.ts';
import { sampleExportJob, withScenePack } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import {
  difficultyKey,
  drawnFrameHashes,
  hashDrawnFrames,
  exportFramesDir,
  extractFrame,
  greyFrame,
  regionDifference,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { fakeOnlineAnswers, fakeOnlineOf } from './fake-online.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { SAVES_SHOTS } from './shots.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';

const OSU_TEXT = syntheticOsuFile('click.wav');
const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const framesDir = exportFramesDir('layout-preset-export');
/** A second of the video in which each part of it is shown. */
const PARTS = { 'player-card': 0.75, 'beatmap-card': 1.75, gameplay: 2.5, results: 3.7 };

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;
/** The cards, the results and the part of the play every preset's export shows. */
const PROGRAM = {
  ...TEST_PLAN,
  intro: {
    ...TEST_PLAN.intro,
    playerCard: { enabled: true, duration: 1000 },
    beatmapCard: { enabled: true, duration: 1000 },
  },
  outro: { ...TEST_PLAN.outro, results: { enabled: true, duration: 1000 } },
  keep: [{ start: 1600, end: 2600 }],
};

let videos: string;

/** The preset that is exported a second time, to show that the same job draws the same pixels. */
const REPEATED = 'builtin:showcase';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
  render = watchRenderWindow(launched);
  await fakeOnlineAnswers(launched);
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(
    set,
    makeZip([
      { name: DIFFICULTY, data: OSU_TEXT },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await writeFile(replay, syntheticReplayFile(OSU_TEXT));
  await answerImportDialog(launched.app, [set, replay]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  const [played] = await invoke(page, 'library.listReplays', {});
  if (!played) throw new Error('The replay was not imported');
  videos = path.join(launched.tempDir, 'out');
  const job = sampleExportJob();
  const beatmap = await difficultyKey(page, DIFFICULTY);
  job.source = {
    kind: 'replay',
    replayId: played.id,
    beatmap,
    utcOffset: null,
    skipIntro: job.source.skipIntro,
  };
  // The pixels are compared before they are encoded, so the encoder only has to be quick.
  job.video = {
    ...job.video,
    width: 1280,
    height: 720,
    fps: 30,
    quality: 'draft',
    encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
  };
  job.timeline = editTimelineOf(PROGRAM, job, longPlayFacts(1));
  job.online = await fakeOnlineOf(page, {
    md5: beatmap.md5,
    playerName: played.playerName ?? 'Synthetic Player',
    topPlays: true,
  });
  job.output = { folder: videos, fileNameTemplate: 'video', range: null };
  base = job;
});

afterAll(async () => {
  await launched?.close();
});

/** The base job in the look of the built-in preset `id`, written to `name`. */
function inPreset(id: string, name: string): ExportJob {
  const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
  const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
  // Every scene in the style the preset names: none falls back.
  expect(applied.warnings.scenes).toEqual([]);
  const job = structuredClone(base);
  job.timeline = editTimelineOf(PROGRAM, job, longPlayFacts(1), applied.tracks);
  if (preset.shape !== undefined) {
    job.timeline.shape = preset.shape;
    const { width, height } = REFERENCE_FRAMES[preset.shape];
    job.video = { ...job.video, width, height };
  }
  for (const card of cardClipsOf(job.timeline)) {
    card.styleId = applied.scenes[card.scene][0]!.styleId;
    card.options = structuredClone(applied.scenes[card.scene][0]!.options);
    card.theme = structuredClone(applied.scenes[card.scene][0]!.theme);
  }
  // The failure effect is drawn in the theme of the results card, as a project starts with it.
  for (const track of job.timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'fail') clip.theme = structuredClone(applied.scenes.results[0]!.theme);
    }
  }
  job.output.fileNameTemplate = name;
  return job;
}

/** Writes the frame of `item` that shows `part`, as `<name>-<part>.png`, when the run saves pictures. */
function keepFrame(item: ExportQueueItem, name: string, part: keyof typeof PARTS): void {
  if (!SAVES_SHOTS && !process.env.ORD_EXPORT_FRAMES_DIR) return;
  extractFrame(videoFile(videos, item), PARTS[part], path.join(framesDir, `${name}-${part}.png`));
}

describeWithFfmpeg('The built-in presets', () => {
  // This one exports every built-in preset, and one of them twice; the time grows when the machine
  // is busy, so its limit is above the suite's (a timeout, not a speed requirement).
  it('export every element and scene in its own style, and a second export of one draws the same pixels', async () => {
    for (const { id } of BUILTIN_LAYOUT_PRESETS) {
      const name = id.replace('builtin:', '');
      const first = await runExport(page, inPreset(id, name));
      expect(first.error).toBeNull();
      // Nothing was drawn in another style than the layout's, or left out.
      expect(first.warnings).toEqual([]);
      const drawn = await drawnFrameHashes(page, first);
      expect(drawn.length).toBe(first.progress?.frames);
      // Not one picture over and over.
      expect(new Set(drawn).size).toBeGreaterThan(drawn.length / 2);
      if (id === REPEATED) {
        const second = await runExport(page, inPreset(id, `${name}-again`));
        expect(await drawnFrameHashes(page, second)).toEqual(drawn);
      }
      for (const part of Object.keys(PARTS) as (keyof typeof PARTS)[]) keepFrame(first, name, part);
    }
    expect(render.errors).toEqual([]);
  }, 240_000);
});

describeWithFfmpeg('A card drawn in a style pack the job carries', () => {
  it('exports from the job’s own copy of a pack the app does not have, in place of the built-in card', async () => {
    // No style pack is installed in the app: the job carries the pack, and the export draws it.
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    const plain = inPreset('builtin:showcase', 'card-builtin');
    const packed = withScenePack(
      inPreset('builtin:showcase', 'card-pack'),
      'results',
      { bar: true, colour: '#00ff00', size: 80 },
      { natural: 2000, settle: 500 },
    );
    expect(packed.look.stylePacks.map((pack) => pack.manifest.id)).toEqual([
      'example:results.plain',
    ]);
    const first = await runExport(page, packed);
    expect(first.error).toBeNull();
    // Nothing fell back to the default card, and no file of the pack was missing.
    expect(first.warnings).toEqual([]);
    const drawn = await drawnFrameHashes(page, first);
    const builtin = await drawnFrameHashes(page, await runExport(page, plain));
    expect(drawn.length).toBe(builtin.length);
    // Only the results differ: the intro cards and the gameplay are the same frames.
    const before = Math.floor(drawn.length * 0.45);
    expect(drawn.slice(0, before)).toEqual(builtin.slice(0, before));
    expect(drawn.slice(-20).some((hash, i) => hash !== builtin.slice(-20)[i])).toBe(true);
    keepFrame(first, 'card-pack', 'results');
    expect(render.errors).toEqual([]);
  });
});

describeWithFfmpeg('A card that shows a picture of the library', () => {
  it('draws the file its option names, which the job lists, and nothing without one', async () => {
    const file = path.join(launched.tempDir, 'card-picture.png');
    await writeFile(file, solidPng(8, 8, [255, 255, 255, 255]));
    await answerImportDialog(launched.app, [file]);
    const picked = (await invoke(page, 'dialog.pickAsset', { types: ['png'] }))!;
    const packOptions = { natural: 2000, settle: 500, picture: true };
    const withPicture = withScenePack(
      inPreset('builtin:showcase', 'card-picture'),
      'results',
      { bar: false, colour: '#00ff00', size: 80, picture: picked.sha256 },
      packOptions,
    );
    withPicture.look.assets = [{ sha256: picked.sha256, type: 'png', name: picked.name }];
    const without = withScenePack(
      inPreset('builtin:showcase', 'card-no-picture'),
      'results',
      { bar: false, colour: '#00ff00', size: 80 },
      packOptions,
    );
    const first = await runExport(page, withPicture);
    expect(first.error).toBeNull();
    // The file was loaded from the library: nothing was missing.
    expect(first.warnings).toEqual([]);
    const second = await runExport(page, without);
    expect(second.error).toBeNull();
    // The pack draws the picture 400 × 225 px from (760, 180) of a 1920 × 1080 frame.
    const region = { x: 534, y: 134, width: 212, height: 120 };
    const a = greyFrame(videoFile(videos, first), PARTS.results);
    const b = greyFrame(videoFile(videos, second), PARTS.results);
    expect(regionDifference(a, b, 1280, region)).toBeGreaterThan(100);
    // Outside it the two frames are the same card.
    expect(regionDifference(a, b, 1280, { x: 0, y: 467, width: 1280, height: 200 })).toBeLessThan(
      4,
    );
    keepFrame(first, 'card-picture', 'results');
    expect(render.errors).toEqual([]);
  });
});
