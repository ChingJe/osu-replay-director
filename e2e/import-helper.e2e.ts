// The import helper of the export tests (`importFolders`) on a beatmap set whose beatmap has a
// video: the import asks whether to keep the video, and the helper answers, so the import ends
// instead of waiting for someone to click.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makePng } from '../test-support/images.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { importFolders } from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav } from './synthetic-map.ts';

const osu = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
  metadata: { Title: 'Video Song', Artist: 'Synthetic Artist', Creator: 'Test', Version: 'V' },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
  events: ['0,0,"bg.png",0,0', 'Video,0,"video.mp4"'],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: ['100,100,1000,5,0,0:0:0:0:', '220,140,1500,1,2,0:0:0:0:'],
});

let launched: LaunchedApp;

beforeAll(async () => {
  launched = await launchApp();
  await launched.page.waitForSelector('#import-button', { timeout: 60_000 });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

it('imports a beatmap set with a video by answering the question', async () => {
  const folder = path.join(launched.tempDir, 'source', 'Video Set');
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'v.osu'), osu);
  await writeFile(path.join(folder, 'click.wav'), clickTrackWav(4000));
  await writeFile(
    path.join(folder, 'bg.png'),
    makePng(64, 36, () => [255, 255, 255, 255]),
  );
  // The question only lists the file; its content is never played.
  await writeFile(path.join(folder, 'video.mp4'), Buffer.alloc(2048, 3));
  await importFolders(launched, [folder]);
  const sets = await invoke(launched.page, 'library.listBeatmapSets', {});
  expect(sets).toHaveLength(1);
}, 180_000);
