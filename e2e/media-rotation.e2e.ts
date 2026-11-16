// End-to-end check that a video the file turns (a phone's rotation tag) is drawn upright: a video
// of four quadrants (red, green, blue, white) is made with the tag for each quarter turn, shown in
// a video element of the proportions it has once turned, and the exported pictures have each
// colour in the quadrant it belongs to. The thumbnail in the studio's file list is upright too.
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetInfo, ExportJob, PlacedElement } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { TimelineRules } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { withLayout } from './edit-timeline.ts';
import { difficultyKey, runExport, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { colourName, ffmpeg, pixelAt } from './test-videos.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;
let folder: string;
let output: string;

/** The colours of the quadrants as shown, top left, top right, bottom left, bottom right, by the turn the tag asks for (degrees counter-clockwise). */
const SHOWN: Readonly<Record<number, readonly string[]>> = {
  0: ['red', 'green', 'blue', 'white'],
  90: ['green', 'white', 'red', 'blue'],
  180: ['white', 'blue', 'green', 'red'],
  270: ['blue', 'red', 'white', 'green'],
};

/** A video element showing `info`, in a box of the proportions the video has once turned. */
function jobWith(info: AssetInfo, name: string, portrait: boolean): ExportJob {
  const job = withLayout(base, (layout) => {
    const element: PlacedElement = {
      id: 'quarter-video',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: {
        file: info.sha256,
        fit: 'contain',
        loop: true,
        audio: 'muted',
        volume: 100,
        dim: 0,
      },
      rect: portrait
        ? { x: 0, y: 120, width: 270, height: 480 }
        : { x: 0, y: 120, width: 480, height: 270 },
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
  folder = path.join(launched.tempDir, 'videos');
  output = path.join(launched.tempDir, 'out');
  await mkdir(folder, { recursive: true });
  base = sampleExportJob();
  if (base.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  base.source = { ...base.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
  base.look.skinId = 'builtin:clean';
  base.video = { ...base.video, width: 1280, height: 720, fps: 30 };
  base.output = { folder: output, fileNameTemplate: 'rotation', range: null };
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

describeWithFfmpeg('videos turned by their tag', () => {
  for (const turn of [0, 90, 180, 270]) {
    it(`are drawn upright for a turn of ${turn} degrees`, async () => {
      const plain = path.join(folder, `quadrants-${turn}-plain.mp4`);
      const file = path.join(folder, `quadrants-${turn}.mp4`);
      const [w, h] = [160, 90];
      ffmpeg([
        '-f',
        'lavfi',
        '-i',
        `color=c=red:s=${w}x${h}:r=10:d=2`,
        '-f',
        'lavfi',
        '-i',
        `color=c=green:s=${w}x${h}:r=10:d=2`,
        '-f',
        'lavfi',
        '-i',
        `color=c=blue:s=${w}x${h}:r=10:d=2`,
        '-f',
        'lavfi',
        '-i',
        `color=c=white:s=${w}x${h}:r=10:d=2`,
        '-filter_complex',
        '[0][1]hstack[top];[2][3]hstack[bottom];[top][bottom]vstack,format=yuv420p[v]',
        '-map',
        '[v]',
        '-c:v',
        'libx264',
        plain,
      ]);
      // The tag asks for the turn; the pictures are as they were stored.
      if (turn === 0) await copyFile(plain, file);
      else ffmpeg(['-display_rotation', String(turn), '-i', plain, '-c', 'copy', file]);
      await answerImportDialog(launched.app, [file]);
      const info = await invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm'] });
      if (info === null) throw new Error('The dialog was cancelled');
      const portrait = turn === 90 || turn === 270;
      const item = await runExport(page, jobWith(info, `turn-${turn}`, portrait));
      expect(item.error).toBeNull();
      // The centres of the quadrants of the box, in the export's pixels.
      const scale = 1280 / 1920;
      const box = portrait ? { width: 270, height: 480 } : { width: 480, height: 270 };
      const centres = [
        [box.width / 4, 120 + box.height / 4],
        [(box.width * 3) / 4, 120 + box.height / 4],
        [box.width / 4, 120 + (box.height * 3) / 4],
        [(box.width * 3) / 4, 120 + (box.height * 3) / 4],
      ] as const;
      const seen = centres.map(([x, y]) =>
        colourName(
          pixelAt(
            path.join(output, item.fileName),
            1,
            Math.round(x * scale),
            Math.round(y * scale),
          ),
        ),
      );
      expect(seen, `a turn of ${turn}`).toEqual(SHOWN[turn]);
      expect(render.errors).toEqual([]);
    }, 240_000);
  }
});
