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
import { exportWorker } from './export-worker.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { saveShot } from './shots.ts';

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
  await saveShot(page, name);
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
    const work = await exportWorker<ExportWork | null>(launched.app, 'exportWorker.next', {});
    expect(work).not.toBeNull();
    const job: ExportJob = work!.job;
    expect(job.source).toMatchObject({ kind: 'auto', beatmap: { setId: expect.any(String) } });
    expect(job.video).toMatchObject({ fps: 30, motionBlur: { enabled: true, frames: 8 } });
    expect(job.output.fileNameTemplate).toBe('{player} {title}');
    // Nothing else is handed out while it runs.
    expect(await exportWorker(launched.app, 'exportWorker.next', {})).toBeNull();

    const progress: ExportProgress = {
      phase: 'video',
      frame: 120,
      frames: 300,
      renderFps: 48.5,
      etaSeconds: 4,
    };
    expect(
      await exportWorker(launched.app, 'exportWorker.progress', { id: work!.id, progress }),
    ).toEqual({
      cancelled: false,
    });
    await page.waitForSelector('.queue-item[data-state="running"]');
    await page.waitForFunction(() =>
      document.querySelector('.queue-item__detail')?.textContent?.includes('120 / 300 frames'),
    );
    expect(await page.getAttribute('#export-queue-button', 'class')).toContain('is-running');
    await screenshot('export-queue-running');

    await writeBytes(work!.id, 0, [0, 0, 0, 8, 102, 116, 121, 112]);
    await exportWorker(launched.app, 'exportWorker.finish', {
      id: work!.id,
      warnings: [],
      peakLimited: null,
    });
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

  it('cancels a waiting job, and clears the finished ones and keeps the waiting ones', async () => {
    for (let n = 0; n < 3; n++) {
      await page.keyboard.press('Control+KeyE');
      await page.waitForSelector('dialog[data-dialog="export"][open]');
      await page.click('#export-start');
      await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    }
    const states = async (): Promise<string[]> =>
      (await invoke(page, 'export.queue', {})).items.map((item) => item.state);
    expect(await states()).toEqual(['done', 'queued', 'queued', 'queued']);
    await openQueuePanel();
    const cancel = '.queue-item[data-state="queued"] [data-queue-action="cancel"]';
    const cancelled = '.queue-item[data-state="cancelled"]';
    for (let n = 1; n <= 2; n++) {
      await page.locator(cancel).first().click();
      await untilValue(
        () => page.locator(cancelled).count(),
        (count) => count === n,
      );
    }
    expect(await page.locator('.queue-item').count()).toBe(4);
    await saveShot(page, 'export-queue-clear');
    await page.click('[data-queue-action="clear"]');
    await page.waitForSelector(cancelled, { state: 'detached' });
    expect(await page.locator('.queue-item').count()).toBe(1);
    expect(await page.getAttribute('.queue-item', 'data-state')).toBe('queued');
    expect(await states()).toEqual(['queued']);
    // Nothing finished is left to clear.
    expect(await page.locator('[data-queue-action="clear"]').isVisible()).toBe(false);
    await page.click(cancel);
    await page.waitForSelector('.queue-item[data-state="cancelled"]');
    await page.click('[data-queue-action="clear"]');
    await page.waitForSelector('.queue-panel__empty');
    // Closed, the empty queue's button goes away.
    await page.keyboard.press('Escape');
    await page.waitForSelector('#export-queue-button', { state: 'hidden' });
    expect(await exportWorker(launched.app, 'exportWorker.next', {})).toBeNull();
  });

  it('shows a failed export on the taskbar button and in the page, as the settings say', async () => {
    // What the window and the wake lock are told; the window is said to be behind another one.
    await launched.app.evaluate(({ BrowserWindow, powerSaveBlocker }) => {
      const told: string[] = [];
      (globalThis as { ordTestTold?: string[] }).ordTestTold = told;
      const window = BrowserWindow.getAllWindows()[0]!;
      window.setProgressBar = (share, options) => told.push(`bar ${share} ${options?.mode ?? ''}`);
      window.flashFrame = (on) => told.push(`flash ${on}`);
      const { start, stop } = powerSaveBlocker;
      powerSaveBlocker.start = (type) => {
        told.push('awake');
        return start.call(powerSaveBlocker, type);
      };
      powerSaveBlocker.stop = (id) => {
        told.push('asleep');
        return stop.call(powerSaveBlocker, id);
      };
      window.emit('blur');
    });
    const told = (): Promise<string[]> =>
      launched.app.evaluate(() =>
        (globalThis as unknown as { ordTestTold: string[] }).ordTestTold.splice(0),
      );

    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const work = await exportWorker<ExportWork>(launched.app, 'exportWorker.next', {});
    expect(await told()).toEqual(['bar 0 normal', 'awake']);

    await page.click('#player-settings-button');
    await page.click('[data-category="video"]');
    const heard: string[] = [];
    for (const name of ['keepAwake', 'taskbarProgress', 'taskbarProgress']) {
      await page.click(`[data-switch="${name}"]`);
      heard.push(...(await untilValue(told, (calls) => calls.length > 0)));
    }
    expect(heard).toEqual(['asleep', 'bar -1 ', 'bar 0 normal']);
    await page.locator('[data-setting="keep-awake"]').scrollIntoViewIfNeeded();
    await screenshot('settings-export-queue');

    await exportWorker(launched.app, 'exportWorker.fail', { id: work.id, message: 'No space.' });
    expect(await untilValue(told, (calls) => calls.length > 0)).toEqual([
      'bar 1 error',
      'flash true',
    ]);
    // Its time does not run under the pointer.
    await page.hover('.toast-region .toast--error .msg');
    await screenshot('export-failed-notice');
    // A dialog over the settings: it takes the notice in, and Show leaves both.
    await page.keyboard.press('F1');
    await page.hover('dialog[data-dialog="shortcuts"] .toast-region .toast--error .msg');
    await screenshot('export-failed-notice-dialog');
    const covered = await page.$eval('dialog[data-dialog="shortcuts"]', (dialog) => {
      const toast = dialog.querySelector('.toast')!.getBoundingClientRect();
      const buttons = dialog.querySelectorAll('.dialog__head button, .dialog__foot button');
      const free = [...buttons].filter((button) => {
        const { left, right, top, bottom } = button.getBoundingClientRect();
        return (
          left >= toast.right || right <= toast.left || top >= toast.bottom || bottom <= toast.top
        );
      });
      return { buttons: buttons.length, free: free.length, top: toast.top };
    });
    expect(covered).toEqual({ buttons: 2, free: 2, top: 8 });
    await page.click('.toast-region [data-toast-action="show"]');
    await page.waitForSelector('dialog[data-dialog="shortcuts"]', { state: 'detached' });
    await page.waitForSelector('[data-settings="screen"]', { state: 'detached' });
    await page.waitForSelector('#export-queue:not([hidden]) .queue-item[data-state="failed"]');
    await screenshot('export-failed-queue');
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.emit('focus');
    });
    expect(await told()).toEqual(['bar -1 ', 'flash false']);
    expect(launched.consoleErrors).toEqual([]);
  });
});
