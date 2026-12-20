// End-to-end check that media files in folders with non-ASCII names and paths longer than 260
// characters (what Windows used to refuse) work through the whole flow: a video there is linked,
// taken away and found again with Relink…, a file ffmpeg has to convert is converted from there,
// and videos are exported into such a folder (with the built-in encoder and with ffmpeg, which
// opens the path itself). The folders are made in the test's temporary folder.
import { copyFile, mkdir, readFile, rename, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { probe, runExport, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { calendarNow, untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import {
  PANEL,
  closeOpenDialogs,
  confirmImportPanel,
  openImportPanel,
  untilFileRead,
} from './media-panel.ts';
import { ffmpeg, makeVideo } from './test-videos.ts';
import { openAutoStudio, playerJob, quickJob } from './studio-elements.ts';

/** Longer than the 260 characters Windows paths were limited to. */
const LONG_PATH = 270;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** A folder with CJK names, so deep that a file in it has a path longer than `LONG_PATH`. */
let home: string;
/** Another such folder, for where the linked file moves to. */
let elsewhere: string;
/** The job the player offers, as the tests change it. */
let base: ExportJob;
/** The key of the linked file. */
let key = '';

const NAME = '錄影檔案 測試.mp4';
const row = (): string => `[data-media="${key}"]`;

/**
 * A folder under `root` of CJK names, deep enough that a file with `NAME` in it has a path of at
 * least `LONG_PATH` characters (a name is kept below the 255 bytes file systems allow).
 */
async function deepFolder(root: string, label: string): Promise<string> {
  let folder = path.join(root, `中文資料夾-${label}`);
  for (let level = 0; path.join(folder, NAME).length < LONG_PATH; level++) {
    folder = path.join(folder, `很長的資料夾名稱第${level}層用來測試路徑長度`);
  }
  await mkdir(folder, { recursive: true });
  return folder;
}

/** Has the page ask for the state of the linked files (as it does when the window gets the focus). */
async function lookAgain(): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

/** Waits for the row of the linked file to be in `state`. */
async function inState(state: 'ok' | 'offline'): Promise<void> {
  await untilValue(
    async () => {
      await lookAgain();
      return page.locator(`${row()}[data-state="${state}"]`).count();
    },
    (count) => count === 1,
    { timeoutMs: 20_000, intervalMs: 300 },
  );
}

/** Reads a video of the long folder through a short path (ffprobe and the like may not take a long one). */
async function probed(file: string): Promise<ReturnType<typeof probe>> {
  const copy = path.join(launched.tempDir, 'probe.mp4');
  await copyFile(file, copy);
  return probe(copy);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
  home = await deepFolder(launched.tempDir, '甲');
  elsewhere = await deepFolder(launched.tempDir, '乙');
  base = await playerJob(page);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('files in folders with non-ASCII names and long paths', () => {
  it('has made paths of the length that matters', () => {
    expect(path.join(home, NAME).length).toBeGreaterThanOrEqual(LONG_PATH);
    expect(path.join(elsewhere, NAME).length).toBeGreaterThanOrEqual(LONG_PATH);
  });

  it('links a video there, in place', async () => {
    const original = path.join(home, NAME);
    makeVideo(
      path.join(launched.tempDir, 'source.mp4'),
      ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
      ['-c:a', 'aac'],
    );
    await copyFile(path.join(launched.tempDir, 'source.mp4'), original);
    // As old as a finished recording: a file changed a moment ago is taken as still being written.
    const then = new Date(calendarNow() - 60_000);
    await utimes(original, then, then);
    await openImportPanel(launched, [original]);
    await page.locator(`${PANEL} [data-store="link"]`).check();
    await confirmImportPanel(page);
    const info = await untilValue(
      async () => (await invoke(page, 'assets.list', {})).find((asset) => asset.name === NAME),
      (found) => found !== undefined,
      { timeoutMs: 20_000 },
    );
    key = info!.sha256;
    expect(key).toMatch(/^link-/);
    await page.waitForSelector(`${row()} [data-mark="linked"]`);
    await inState('ok');
  });

  it('shows Media offline when it is taken away, and finds it again with Relink…', async () => {
    const moved = path.join(elsewhere, NAME);
    // The page reads a file it was just given for its picture; taking it away then answers 404.
    await untilFileRead(page.locator(row()));
    await rename(path.join(home, NAME), moved);
    await inState('offline');
    expect(await page.textContent(`${row()} [data-trouble="offline"]`)).toContain(NAME);
    await page.click(`${row()} [data-media-relink]`);
    await page.waitForSelector('dialog[data-dialog="relink"]');
    await answerImportDialog(launched.app, [moved]);
    await page.click('dialog[data-dialog="relink"] [data-action="choose-file"]');
    const candidate = page.locator('dialog[data-dialog="relink"] [data-candidate="same"]');
    await candidate.waitFor();
    await candidate.locator('[data-action="relink-to"]').click();
    await page.waitForSelector('dialog[data-dialog="relink"]', { state: 'detached' });
    await inState('ok');
    const info = (await invoke(page, 'assets.list', {})).find((asset) => asset.name === NAME);
    expect(info?.sha256).toBe(key);
  });

  it('converts a file that has to be converted, from there', async () => {
    const source = path.join(elsewhere, '轉檔來源.nut');
    // A format the app does not read itself, which ffmpeg does.
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=160x120:rate=10:duration=1',
      '-c:v',
      'mpeg4',
      source,
    ]);
    await openImportPanel(launched, [source]);
    const card = page.locator(`${PANEL} [data-verdict-card]`);
    expect(await card.getAttribute('data-verdict-card')).toBe('convert');
    await confirmImportPanel(page);
    const converted = await untilValue(
      async () =>
        (await invoke(page, 'assets.list', {})).find((asset) => asset.converted !== undefined),
      (found) => found !== undefined,
      { timeoutMs: 60_000, intervalMs: 300 },
    );
    expect(converted!.name).toContain('轉檔來源');
    await closeOpenDialogs(page);
  });

  for (const encoder of ['built-in', 'ffmpeg'] as const) {
    it(`exports a video into such a folder with ${encoder === 'built-in' ? 'the built-in encoder' : 'ffmpeg'}`, async () => {
      const folder = await deepFolder(launched.tempDir, `丙-${encoder}`);
      // The folder is one the user chose.
      await answerImportDialog(launched.app, [folder]);
      expect(await invoke(page, 'dialog.pickOutputFolder', { title: 'Folder' })).toBe(folder);
      const job = quickJob(base, folder, '輸出的影片');
      job.output.range = { start: 1000, end: 2000 };
      if (encoder === 'ffmpeg') {
        job.video.encoder = { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 };
      }
      const item = await runExport(page, job);
      expect(item.error).toBeNull();
      expect(item.state).toBe('done');
      const file = path.join(folder, item.fileName);
      expect(file.length).toBeGreaterThanOrEqual(LONG_PATH);
      expect((await stat(file)).size).toBeGreaterThan(1000);
      expect((await readFile(file)).subarray(4, 8).toString('latin1')).toBe('ftyp');
      expect((await probed(file)).video).toMatchObject({ codec: 'h264' });
      expect(render.errors).toEqual([]);
    });
  }

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
