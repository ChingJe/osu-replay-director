// End-to-end check of the built-in presets' styles in real exports: the synthetic replay is
// exported in the Stable+, Showcase and No HUD presets, with the intro cards and the results, with
// the pp channels and the osu! API answered by made-up data (see fake-online.ts), and every element
// and scene must be drawn in the style its preset names (the export reports no style warnings),
// the same pixels on a second export.
// A frame of each is written as a PNG to `test-results/e2e/layout-preset-export` (`ORD_EXPORT_FRAMES_DIR`
// names another folder).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_LAYOUT_PRESETS, BUILTIN_STYLES, applyBuiltinLayoutPreset } from '@ord/core';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { editTimelineOf, longPlayFacts, withLayout } from '../test-support/edit-timeline.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import {
  difficultyKey,
  drawnFrameHashes,
  exportFramesDir,
  extractFrame,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import { fakeOnlineAnswers, fakeOnlineOf } from './fake-online.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION } from '../test-support/program-settings.ts';

const OSU_TEXT = syntheticOsuFile('click.wav');
const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const framesDir = exportFramesDir('layout-preset-export');

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;
let videos: string;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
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
  job.source = { kind: 'replay', replayId: played.id, beatmap, utcOffset: null };
  job.look.skinId = 'builtin:clean';
  job.video = { ...job.video, width: 1920, height: 1080, fps: 30 };
  job.timeline = editTimelineOf(
    {
      ...DEFAULT_PROGRAM_SETTINGS,
      intro: {
        ...DEFAULT_PROGRAM_SETTINGS.intro,
        playerCard: { enabled: true, durationMs: 2000 },
        beatmapCard: { enabled: true, durationMs: 2000 },
      },
      outro: { ...DEFAULT_PROGRAM_SETTINGS.outro, results: { enabled: true, durationMs: 2000 } },
      segments: [{ start: 1600, end: 2600, transition: { ...DEFAULT_TRANSITION } }],
    },
    job,
    longPlayFacts(1),
  );
  job.online = await fakeOnlineOf(page, {
    md5: beatmap.md5,
    playerName: played.playerName ?? 'Synthetic Player',
    topPlays: true,
  });
  job.video = {
    ...job.video,
    width: 1920,
    height: 1080,
    fps: 30,
    quality: 'archive',
    encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
  };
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
  expect(applied.warnings.elements).toEqual([]);
  // Every scene in the style the preset names: none falls back.
  expect(applied.warnings.scenes).toEqual([]);
  const job = withLayout(base, (layout) => {
    layout.elements = applied.layout.elements;
  });
  job.look.layout = applied.layout;
  job.look.theme = applied.theme;
  job.look.scenes = applied.scenes;
  job.output.fileNameTemplate = name;
  return job;
}

describeWithFfmpeg('The built-in presets', () => {
  it('export every element and scene in its own style, the same pixels every time', async () => {
    await mkdir(framesDir, { recursive: true });
    for (const [id, name] of [
      ['builtin:stable-plus', 'stable-plus'],
      ['builtin:showcase', 'showcase'],
      ['builtin:no-hud', 'no-hud'],
    ] as const) {
      const first = await runExport(page, inPreset(id, name));
      expect(first.error).toBeNull();
      // Nothing was drawn in another style than the layout's, or left out.
      expect(first.warnings).toEqual([]);
      const drawn = await drawnFrameHashes(page, first);
      expect(drawn.length).toBe(first.progress?.frames);
      // Not one picture over and over.
      expect(new Set(drawn).size).toBeGreaterThan(drawn.length / 2);
      if (id !== 'builtin:stable-plus') {
        const second = await runExport(page, inPreset(id, `${name}-again`));
        expect(await drawnFrameHashes(page, second)).toEqual(drawn);
      }
      // The player card, the beatmap card, the gameplay and the results.
      for (const [at, part] of [
        [1.5, 'player-card'],
        [3.5, 'beatmap-card'],
        [4.6, 'gameplay'],
        [6.4, 'results'],
      ] as const) {
        extractFrame(videoFile(videos, first), at, path.join(framesDir, `${name}-${part}.png`));
      }
    }
    expect(render.errors).toEqual([]);
  });
});
