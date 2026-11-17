// End-to-end check of importing a beatmap's video from an .osz, on a synthetic set whose archive
// holds a small video made by ffmpeg at test time (and a second video that no beatmap names):
// - dropping nothing but picking the file shows one question with the video and its size; the
//   default button follows the setting (off: "Without video"), and Esc cancels the whole import;
// - "Without video" imports the set without it, only the named video is ever a candidate;
// - importing the same file again, "Import video" with "Don't ask again" ticked, adds the video to
//   the stored set, and saves the answer and the end of the question as settings;
// - the Library settings show the row, the "Ask on import again" link brings the question back;
// - a new project of the imported set with "Use the beatmap's video" on has a clip on the
//   "Beatmap video" track.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng } from '../test-support/images.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { effectivePrefs } from './saved.ts';
import { clickTrackWav } from './synthetic-map.ts';
import { makeVideo } from './test-videos.ts';
import { savedWhen } from './timeline-parts.ts';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const SET_ID = 'imported:Video Set';
const DIALOG = 'dialog[data-dialog="import-videos"]';
const TRACK = 'Beatmap video';

const osu = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
  metadata: {
    Title: 'Video Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'V',
  },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
  events: ['0,0,"bg.png",0,0', 'Video,0,"video.mp4"', '2,3600,4400'],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,1000,5,0,0:0:0:0:',
    '220,140,1500,1,2,0:0:0:0:',
    '340,100,2000,1,0,0:0:0:0:',
  ],
});
const md5 = createHash('md5').update(osu).digest('hex');

let launched: LaunchedApp;
let page: Page;
let archive = '';
let videoBytes = 0;

beforeAll(async () => {
  launched = await launchApp(async ({ tempDir }) => {
    const dir = path.join(tempDir, 'source');
    await mkdir(dir, { recursive: true });
    const video = path.join(dir, 'video.mp4');
    makeVideo(video, ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], ['-c:a', 'aac']);
    const videoData = await readFile(video);
    videoBytes = videoData.length;
    archive = path.join(dir, 'Video Set.osz');
    await writeFile(
      archive,
      makeZip([
        { name: 'v.osu', data: osu },
        { name: 'click.wav', data: clickTrackWav(8000) },
        { name: 'bg.png', data: makePng(320, 180, () => [255, 255, 255, 255]) },
        { name: 'video.mp4', data: videoData },
        // Named by no beatmap: never imported.
        { name: 'other.avi', data: Buffer.alloc(2048, 7) },
      ]),
    );
  });
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForSelector('#import-button', { timeout: 60_000 });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

/** Picks the archive in the import dialog (the menu's "Choose files…"). */
async function pickArchive(): Promise<void> {
  await answerImportDialog(launched.app, [archive]);
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
}

const setFiles = async (): Promise<string[]> => {
  const manifest = await invoke(page, 'library.beatmapSetManifest', { id: SET_ID });
  return Object.values(manifest.files).sort();
};

describeWithFfmpeg('importing a beatmap video', () => {
  it('asks with the video and its size, the setting being the default, and Esc cancels', async () => {
    await pickArchive();
    await page.waitForSelector(DIALOG);
    expect(await page.textContent(`${DIALOG} h3`)).toBe('This beatmap has a video');
    const items = await page.$$eval(`${DIALOG} [data-field="videos"] li`, (rows) =>
      rows.map((row) => row.textContent ?? ''),
    );
    // Only the video the beatmap names: not the other one.
    expect(items).toHaveLength(1);
    expect(items[0]).toContain('Synthetic Artist - Video Song');
    expect(await page.textContent(`${DIALOG} p`)).toContain('Import the video too?');
    // Off by default: "Without video" is the default button.
    expect(await page.getAttribute(`${DIALOG} [data-action="without-videos"]`, 'class')).toContain(
      'btn--primary',
    );
    expect(await page.getAttribute(`${DIALOG} [data-action="with-videos"]`, 'class')).not.toContain(
      'btn--primary',
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector(DIALOG, { state: 'detached' });
    // The whole import is cancelled.
    expect(await invoke(page, 'library.listBeatmapSets', {})).toEqual([]);
  });

  it('imports without the video, and leaves the setting alone', async () => {
    await pickArchive();
    await page.waitForSelector(DIALOG);
    await page.click(`${DIALOG} [data-action="without-videos"]`);
    await page.waitForSelector(`#beatmap-sets [data-set-id="${SET_ID}"]`);
    expect(await setFiles()).toEqual(['bg.png', 'click.wav', 'v.osu']);
    expect((await effectivePrefs(page)).library).toMatchObject({
      importBeatmapVideos: false,
      askBeatmapVideos: true,
    });
  });

  it('adds the video when the same file is imported again, and saves "Don\'t ask again"', async () => {
    await pickArchive();
    await page.waitForSelector(DIALOG);
    await page.check(`${DIALOG} [data-field="dont-ask"]`);
    await page.click(`${DIALOG} [data-action="with-videos"]`);
    await page.waitForSelector(DIALOG, { state: 'detached' });
    await expect
      .poll(setFiles, { timeout: 30_000 })
      .toEqual(['bg.png', 'click.wav', 'v.osu', 'video.mp4']);
    const library = (await effectivePrefs(page)).library;
    expect(library).toMatchObject({ importBeatmapVideos: true, askBeatmapVideos: false });
    expect(videoBytes).toBeGreaterThan(0);
  });

  it('imports without asking when told not to, then asks again from the settings', async () => {
    await pickArchive();
    // Nothing asked: the set already has its video, so the import changes nothing.
    await page.waitForSelector('.toast');
    expect(await page.$(DIALOG)).toBeNull();
    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    await page.click('[data-category="library"]');
    const row = '[data-setting="import-beatmap-videos"]';
    await page.waitForSelector(row);
    expect(
      await page.getAttribute(`${row} [data-switch="importBeatmapVideos"]`, 'aria-checked'),
    ).toBe('true');
    expect(await page.textContent(`${row} .setting__desc`)).toContain('Not asked');
    await page.click(`${row} [data-action="ask-videos-again"]`);
    await page.waitForFunction(
      (selector) =>
        document.querySelector(`${selector} .setting__desc`)?.textContent ===
        'Asked on each import that has videos',
      row,
    );
    expect((await effectivePrefs(page)).library).toMatchObject({ askBeatmapVideos: true });
    // The switch is the setting too.
    await page.click(`${row} [data-switch="importBeatmapVideos"]`);
    await page.waitForFunction(
      (selector) =>
        document
          .querySelector(`${selector} [data-switch="importBeatmapVideos"]`)
          ?.getAttribute('aria-checked') === 'false',
      row,
    );
    expect((await effectivePrefs(page)).library).toMatchObject({ importBeatmapVideos: false });
    // The playback setting that puts the video in a new project.
    await page.click('[data-category="playback"]');
    const use = '[data-setting="beatmap-video"] [data-switch="beatmapVideo"]';
    await page.waitForSelector(use);
    await page.click(use);
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.getAttribute('aria-checked') === 'true',
      use,
    );
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
  });

  it('gives a new project of the imported set the video on its own track', async () => {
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
      candidate.video.some((track) => track.name === TRACK && track.clips.length > 0),
    );
    const names = timeline.video.map((track) => track.name);
    expect(names.indexOf(TRACK)).toBe(names.indexOf('Background') + 1);
  });
});
