// End-to-end check of exporting a video: "Export…" in the player opens the export dialog on
// what the player shows (Auto on a synthetic map), "Export" queues the job, and the queue panel
// follows it to its end. The render window is not part of this test: the test stands in for it
// from the main process (`ORD_TEST_EXPORT_WORKER=1`), calling the `exportWorker.*` channels the
// way the render window does, and the written file is checked on disk.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, ExportProgress, ExportWork, IpcResult } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
});

afterAll(async () => {
  await launched?.close();
});

/** Calls a render window channel from the main process, as the render window would. */
async function worker<T>(channel: string, request: Record<string, unknown>): Promise<T> {
  const result = (await launched.app.evaluate(
    (_electron, [name, body]) =>
      (
        globalThis as unknown as {
          ordTestExportWorker: (channel: string, request: unknown) => Promise<unknown>;
        }
      ).ordTestExportWorker(name, body),
    [channel, request] as const,
  )) as IpcResult<T>;
  if (!result.ok) throw new Error(`${channel}: ${result.error.code} ${result.error.message}`);
  return result.value;
}

/** Writes `bytes` at `position` of the job's file through `exportWorker.writeFile`. */
async function writeBytes(id: string, position: number, bytes: number[]): Promise<void> {
  const result = (await launched.app.evaluate(
    (_electron, [jobId, at, data]) =>
      (
        globalThis as unknown as {
          ordTestExportWorker: (channel: string, request: unknown) => Promise<unknown>;
        }
      ).ordTestExportWorker('exportWorker.writeFile', {
        id: jobId,
        position: at,
        data: new Uint8Array(data).buffer,
      }),
    [id, position, bytes] as const,
  )) as IpcResult<null>;
  if (!result.ok) throw new Error(`writeFile: ${result.error.message}`);
}

async function screenshot(name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
}

async function openQueuePanel(): Promise<void> {
  if ((await page.getAttribute('#export-queue-button', 'aria-expanded')) !== 'true') {
    await page.click('#export-queue-button');
  }
  await page.waitForSelector('#export-queue:not([hidden])');
}

describe('Exporting a video', () => {
  it('imports a synthetic set and plays it with Auto', async () => {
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
    // The queue's button shows only once something was queued.
    expect(await page.isVisible('#export-queue-button')).toBe(false);
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.click(`[data-difficulty="${DIFFICULTY}"]`);
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing);
  });

  it('opens the export dialog with Ctrl+E and closes it with Esc', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  });

  it('queues the job as the dialog sets it', async () => {
    await page.click('#export-video-button');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    // The default name, filled in from the library.
    await page.waitForFunction(() =>
      document
        .querySelector('[data-export-preview]')
        ?.textContent?.startsWith('Auto - Synthetic Artist - Synthetic Song [Auto Test]'),
    );
    await screenshot('export-dialog');
    await page.fill('[data-export-name]', '{player} {title} {bogus}');
    expect(await page.textContent('[data-export-preview]')).toBe(
      'Auto Synthetic Song {bogus}.mp4 Unknown: {bogus}',
    );
    await page.fill('[data-export-name]', '{player} {title}');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
    await page.click('[data-switch="export-motion-blur"]');
    await screenshot('export-dialog-changed');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.waitForFunction(
      () =>
        document.querySelector('#export-queue-button .queue-button__count')?.textContent === '1',
    );
    await openQueuePanel();
    await page.waitForSelector('.queue-item[data-state="queued"]');
    expect(await page.textContent('.queue-item__file')).toBe('Auto Synthetic Song.mp4');
    await screenshot('export-queue-waiting');
  });

  it('follows the render window to the finished file', async () => {
    const work = await worker<ExportWork | null>('exportWorker.next', {});
    expect(work).not.toBeNull();
    const job: ExportJob = work!.job;
    expect(job.source).toMatchObject({ kind: 'auto', beatmap: { setId: expect.any(String) } });
    expect(job.video).toMatchObject({ fps: 30, motionBlur: { enabled: true, frames: 8 } });
    expect(job.output.fileNameTemplate).toBe('{player} {title}');
    // Nothing else is handed out while it runs.
    expect(await worker('exportWorker.next', {})).toBeNull();

    const progress: ExportProgress = {
      phase: 'video',
      frame: 120,
      frames: 300,
      renderFps: 48.5,
      etaSeconds: 4,
    };
    expect(await worker('exportWorker.progress', { id: work!.id, progress })).toEqual({
      cancelled: false,
    });
    await page.waitForSelector('.queue-item[data-state="running"]');
    await page.waitForFunction(() =>
      document.querySelector('.queue-item__detail')?.textContent?.includes('120 / 300 frames'),
    );
    expect(await page.getAttribute('#export-queue-button', 'class')).toContain('is-running');
    await screenshot('export-queue-running');

    await writeBytes(work!.id, 0, [0, 0, 0, 8, 102, 116, 121, 112]);
    await worker('exportWorker.finish', { id: work!.id, warnings: [] });
    await page.waitForSelector('.queue-item[data-state="done"]');
    await screenshot('export-queue-done');
    const videos = path.join(launched.tempDir, 'videos');
    expect(await readdir(videos)).toEqual(['Auto Synthetic Song.mp4']);
    expect([...(await readFile(path.join(videos, 'Auto Synthetic Song.mp4')))]).toEqual([
      0, 0, 0, 8, 102, 116, 121, 112,
    ]);
  });

  it('shows the queue in the library too', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await openQueuePanel();
    await page.waitForSelector('.queue-item[data-state="done"]');
    await screenshot('export-queue-library');
    await page.keyboard.press('Escape');
    await page.click(`[data-difficulty="${DIFFICULTY}"]`);
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  });

  it('cancels a waiting job and clears the finished ones', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await openQueuePanel();
    await page.waitForSelector('.queue-item[data-state="queued"]');
    await page.click('.queue-item[data-state="queued"] [data-queue-action="cancel"]');
    await page.waitForSelector('.queue-item[data-state="cancelled"]');
    await page.click('[data-queue-action="clear"]');
    await page.waitForSelector('.queue-panel__empty');
    // Closed, the empty queue's button goes away.
    await page.keyboard.press('Escape');
    await page.waitForSelector('#export-queue-button', { state: 'hidden' });
    expect(await worker('exportWorker.next', {})).toBeNull();
    expect(launched.consoleErrors).toEqual([]);
  });
});
