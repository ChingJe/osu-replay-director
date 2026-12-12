// End-to-end check of how a conversion under way ends when it is stopped: cancelling it, and
// closing the application while it runs (the question about the imports first, and "Cancel"
// there keeps everything going). Either way the ffmpeg process is gone and no temporary file of
// the import is left in the folders of the application, right after, not only at the next start.
// The video that has to be converted is made by ffmpeg at test time.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { MAX_LISTING_MS, programProcesses } from './processes.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { PANEL, closeOpenDialogs, confirmImportPanel, openImportPanel } from './media-panel.ts';
import { openAutoStudio } from './studio-elements.ts';
import { ffmpeg } from './test-videos.ts';
import { untilValue } from './timing.ts';

/** The folder the imports work in, which stays. */
const SCRATCH_FOLDER = '.ord-import-tmp';
const QUIT_QUESTION = 'dialog[data-dialog="quit-imports"]';

let launched: LaunchedApp;
let page: Page;
/** A video in a format the app does not read itself, long enough to convert for many seconds. */
let longClip = '';

/** What identifies the processes of this test's ffmpeg: the temporary folder their files are in. */
const marker = (): string => path.basename(launched.tempDir);

/** Listing the processes takes a while on Windows, so it is asked less often there. */
const POLL_MS = process.platform === 'win32' ? 1000 : 100;

/**
 * Room added to a test's own 120 s for the process listings it waits on (the wait for ffmpeg to
 * show up, and the wait for it to be gone): a listing that was ended for time is asked again, so
 * the last one of each wait can take `MAX_LISTING_MS`; three such listings, with 10 s to spare.
 */
const LISTING_ROOM_MS = 3 * MAX_LISTING_MS + 10_000;

/** The ffmpeg processes of this test that are running. */
async function ffmpegProcesses(): Promise<number[]> {
  return (await programProcesses('ffmpeg', marker())).map((entry) => entry.pid);
}

/**
 * The temporary files and folders an import leaves while it works, anywhere under `folder`: the
 * import scratch folder itself always exists, what it holds and what lies beside the library's
 * files does not belong there once the imports have ended.
 */
async function importLeftovers(folder: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (entry.name === SCRATCH_FOLDER && entry.isDirectory()) continue;
    if (/^\.?ord-import-/.test(entry.name)) found.push(path.join(entry.parentPath, entry.name));
  }
  return found;
}

/** Starts converting the long clip and waits until ffmpeg is working on it. */
async function startConversion(): Promise<void> {
  await openImportPanel(launched, [longClip]);
  expect((await page.textContent(`${PANEL} [data-action="confirm"]`))?.trim()).toBe(
    'Convert & import',
  );
  await confirmImportPanel(page);
  const job = page.locator('[data-job]');
  await job.waitFor({ timeout: 30_000 });
  await untilValue(
    async () => (await job.locator('[data-job-text]').textContent()) ?? '',
    (text) => text.startsWith('Converting'),
    { timeoutMs: 30_000 },
  );
  // The detector itself works: ffmpeg is there to be found while it converts.
  await untilValue(
    () => ffmpegProcesses().then((pids) => pids.length),
    (count) => count > 0,
    { timeoutMs: 10_000, intervalMs: POLL_MS },
  );
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
  longClip = path.join(launched.tempDir, 'long clip.nut');
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=30:duration=240',
    '-c:v',
    'mpeg4',
    '-q:v',
    '4',
    longClip,
  ]);
}, 300_000);

afterEach(async () => {
  if (page) await closeOpenDialogs(page).catch(() => undefined);
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a conversion that is stopped', () => {
  it(
    'leaves no ffmpeg and no temporary file when it is cancelled',
    async () => {
      await startConversion();
      const job = page.locator('[data-job]');
      await job.locator('[data-media-cancel]').click();
      await page.waitForSelector('[data-job]', { state: 'detached', timeout: 30_000 });
      await untilValue(
        () => ffmpegProcesses(),
        (pids) => pids.length === 0,
        { timeoutMs: 15_000, intervalMs: POLL_MS },
      );
      expect(await importLeftovers(launched.tempDir)).toEqual([]);
      const names = (await invoke(page, 'assets.list', {})).map((asset) => asset.name);
      expect(names.some((name) => name.startsWith('long clip'))).toBe(false);
    },
    120_000 + LISTING_ROOM_MS,
  );

  describe('closing the application meanwhile', () => {
    it(
      'asks first, and keeps converting when the answer is Cancel',
      async () => {
        await startConversion();
        await launched.app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]!.close(),
        );
        await page.waitForSelector(`${QUIT_QUESTION}[open]`, { timeout: 30_000 });
        expect(await page.textContent(`${QUIT_QUESTION} .dialog__head`)).toContain(
          '1 import will be cancelled',
        );
        await page.click(`${QUIT_QUESTION} [data-action="cancel"]`);
        await page.waitForSelector(QUIT_QUESTION, { state: 'detached' });
        expect(await page.locator('[data-job]').count()).toBe(1);
        expect(await ffmpegProcesses()).not.toHaveLength(0);
      },
      120_000 + LISTING_ROOM_MS,
    );

    it(
      'ends the application and ffmpeg when the answer is Quit anyway',
      async () => {
        // The conversion of the test before is still running; otherwise this would pass for nothing.
        expect(await ffmpegProcesses()).not.toHaveLength(0);
        await launched.app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]!.close(),
        );
        await page.waitForSelector(`${QUIT_QUESTION}[open]`, { timeout: 30_000 });
        const closed = launched.app.waitForEvent('close', { timeout: 60_000 });
        await page.click(`${QUIT_QUESTION} [data-action="confirm"]`);
        await closed;
        await untilValue(
          () => ffmpegProcesses(),
          (pids) => pids.length === 0,
          { timeoutMs: 15_000, intervalMs: POLL_MS },
        );
      },
      120_000 + LISTING_ROOM_MS,
    );

    it('leaves no temporary file of the import behind', async () => {
      expect(await importLeftovers(launched.tempDir)).toEqual([]);
    });

    it('starts again with the library as it was, nothing converted', async () => {
      launched = await launched.restart();
      page = launched.page;
      await page.waitForSelector('#beatmap-sets', { timeout: 60_000 });
      const names = (await invoke(page, 'assets.list', {})).map((asset) => asset.name);
      expect(names.some((name) => name.startsWith('long clip'))).toBe(false);
    });
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
