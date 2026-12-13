// End-to-end check of importing a beatmap set again to add the storyboard file an older import
// left out, on a synthetic set: the set is first stored from an archive without its .osb (as
// imports before storyboards were kept stored it), then the full archive is imported with videos
// off:
// - only the .osb is added: the other files keep their modification times and the set keeps the
//   date it was added;
// - the storyboard is found: a new project of the set has its two clips, the one behind the
//   objects under the playfield and the one in front of them right above it.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { makePng, solidPng } from '../test-support/images.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav } from './synthetic-map.ts';
import { savedWhen } from './timeline-parts.ts';

const SET_ID = 'imported:Storyboard Set';
const OSB_NAME = 'Synthetic Artist - Storyboard Song (Test Mapper).osb';
const OSB = [
  '[Events]',
  'Sprite,Foreground,Centre,"dot.png",100,240',
  ' F,0,0,8000,1',
  'Sprite,Overlay,Centre,"dot.png",500,240',
  ' F,0,0,8000,1',
  '',
].join('\n');

const osu = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
  metadata: {
    Title: 'Storyboard Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'V',
  },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
  events: ['0,0,"bg.png",0,0'],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,1000,5,0,0:0:0:0:',
    '220,140,1500,1,2,0:0:0:0:',
    '340,100,2000,1,0,0:0:0:0:',
  ],
});
const md5 = createHash('md5').update(osu).digest('hex');

/** The files of the set but its storyboard. */
const PLAIN = ['bg.png', 'click.wav', 'dot.png', 'v.osu'];

let launched: LaunchedApp;
let page: Page;
let older = '';
let full = '';
let folder = '';

beforeAll(async () => {
  launched = await launchApp(async ({ tempDir, dataDir }) => {
    const files = [
      { name: 'v.osu', data: osu },
      { name: 'click.wav', data: clickTrackWav(8000) },
      { name: 'bg.png', data: makePng(320, 180, () => [255, 255, 255, 255]) },
      { name: 'dot.png', data: solidPng(32, 32, [255, 0, 0, 255]) },
    ];
    // Two archives of one name: the set as an older import stored it, and the whole set.
    for (const [kind, entries] of [
      ['older', files],
      ['full', [...files, { name: OSB_NAME, data: OSB }]],
    ] as const) {
      const dir = path.join(tempDir, kind);
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, 'Storyboard Set.osz');
      await writeFile(file, makeZip([...entries]));
      if (kind === 'older') older = file;
      else full = file;
    }
    folder = path.join(dataDir, 'songs', 'Storyboard Set');
  });
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForSelector('#import-button', { timeout: 60_000 });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

/** Picks `file` in the import dialog (the menu's "Choose files…"). */
async function pick(file: string): Promise<void> {
  await answerImportDialog(launched.app, [file]);
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
}

const setFiles = async (): Promise<string[]> => {
  const manifest = await invoke(page, 'library.beatmapSetManifest', { id: SET_ID });
  return Object.values(manifest.files).sort();
};

/** When each of `names` in the stored set was last written. */
async function writtenTimes(names: readonly string[]): Promise<number[]> {
  return Promise.all(names.map(async (name) => (await stat(path.join(folder, name))).mtimeMs));
}

const dateAdded = async (): Promise<unknown> =>
  JSON.parse(await readFile(path.join(folder, 'meta.json'), 'utf8')).dateAdded;

describe('importing a set again that lacks its storyboard', () => {
  it('adds only the storyboard file, with videos off, and keeps the rest and the date', async () => {
    await pick(older);
    await page.waitForSelector(`#beatmap-sets [data-set-id="${SET_ID}"]`, { timeout: 60_000 });
    expect(await setFiles()).toEqual(PLAIN);
    const added = await dateAdded();
    expect(typeof added).toBe('number');
    const before = await writtenTimes([...PLAIN, 'meta.json']);

    await pick(full);
    await expect.poll(setFiles, { timeout: 30_000 }).toEqual([OSB_NAME, ...PLAIN].sort());
    expect(await readFile(path.join(folder, OSB_NAME), 'utf8')).toBe(OSB);
    expect(await writtenTimes([...PLAIN, 'meta.json'])).toEqual(before);
    expect(await dateAdded()).toBe(added);
  });

  it('finds the storyboard: a new project of the set has its clips behind and in front', async () => {
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click(`#beatmap-sets [data-set-id="${SET_ID}"]`);
    await page.click(`#detail [data-md5="${md5}"]`);
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const timeline = await savedWhen(page, (candidate) =>
      candidate.video.some((track) => track.clips.some((clip) => clip.kind === 'storyboard')),
    );
    const names = timeline.video.map((track) => track.name);
    const back = names.indexOf('Storyboard');
    const front = names.indexOf('Storyboard (front)');
    expect(back).toBeGreaterThan(names.indexOf('Background'));
    expect(back).toBeLessThan(names.indexOf('Playfield'));
    expect(front).toBe(names.indexOf('Playfield') + 1);
    const clips = timeline.video.flatMap((track) =>
      track.clips.filter((clip) => clip.kind === 'storyboard'),
    );
    expect(clips.map((clip) => (clip as { part?: string }).part ?? 'back').sort()).toEqual([
      'back',
      'front',
    ]);
    // The two are linked, so they move, trim and split together.
    expect(timeline.links.some((link) => clips.every((clip) => link.clips.includes(clip.id)))).toBe(
      true,
    );
  });
});
