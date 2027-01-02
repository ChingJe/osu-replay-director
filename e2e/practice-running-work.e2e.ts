// End-to-end check of a practice beside work of the user's that is still running: closing the window
// while the page loads for the practice asks about their export, and no practice starts on an import.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportWork } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportWorker } from './export-worker.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { confirmImportPanel, openImportPanel } from './media-panel.ts';
import { reloaded } from './practising.ts';
import { closeSettings, openSettings } from './settings-start-rows.ts';
import { openAutoStudio } from './studio-elements.ts';
import { ffmpeg } from './test-videos.ts';

const QUESTION = 'dialog[data-dialog="quit-running"]';

let launched: LaunchedApp;
let page: Page;

/** Starts or leaves a practice, closes the window as the page begins to load again, and stays. */
async function closeWhileLoading(what: 'start' | 'leave'): Promise<string> {
  await launched.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    window.webContents.once('did-start-loading', () => window.close());
  });
  const navigated = page.waitForEvent('framenavigated');
  await page.evaluate((how) => {
    if (how === 'start') void window.__ordTestPractise!();
    else document.querySelector<HTMLElement>('[data-action="practice-leave"]')!.click();
  }, what);
  await navigated;
  await page.waitForSelector(`${QUESTION}[open]`, { timeout: 30_000 });
  const asked = (await page.textContent(QUESTION)) ?? '';
  await page.click(`${QUESTION} [data-action="cancel"]`);
  await page.waitForSelector(QUESTION, { state: 'detached' });
  await reloaded(page);
  return asked;
}

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await openAutoStudio(launched);
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('a practice while the user’s work is running', () => {
  it('asks about the export when the window is closed while the page loads again', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const job = await exportWorker<ExportWork | null>(launched.app, 'exportWorker.next', {});
    expect(job).not.toBeNull();
    for (const what of ['start', 'leave'] as const) {
      expect(await closeWhileLoading(what), what).toContain('1 export');
    }
    const { items } = await invoke(page, 'export.queue', {});
    expect(items.map((item) => item.state)).toEqual(['running']);
    // With nothing running the app closes without its question.
    await exportWorker(launched.app, 'exportWorker.fail', { id: job!.id, message: 'Stopped.' });
  }, 180_000);

  it('does not start during an import, which then ends in the project', async () => {
    const clip = path.join(launched.tempDir, 'long clip.nut');
    const source = 'testsrc2=size=1280x720:rate=30:duration=60';
    ffmpeg(['-f', 'lavfi', '-i', source, '-c:v', 'mpeg4', '-q:v', '4', clip]);
    await page.click('[data-tab="media"]');
    await openImportPanel(launched, [clip]);
    await confirmImportPanel(page);
    await page.locator('[data-job]').waitFor({ timeout: 30_000 });
    const reason = 'Wait until the import is done, then start again.';
    expect(await page.evaluate(() => window.__ordTestPractise!())).toBe(reason);
    await page.waitForSelector('dialog[data-dialog="busy"]', { state: 'detached' });
    await openSettings(page, 'tutorials');
    await page.click('[data-tutorial="first"] [data-action="tutorial-start"]');
    await page.waitForSelector(`.toast:has-text("${reason}")`);
    await closeSettings(page);
    await page.locator('[data-job]').waitFor({ state: 'detached', timeout: 120_000 });
    await page.evaluate(() => window.__ordTestFlush!());
    const id = (await page.evaluate(() => window.__ordTestProject?.()))!.id!;
    const file = path.join(launched.dataDir, 'projects', `${id}.json`);
    expect(await readFile(file, 'utf8')).toContain('long clip');
  }, 240_000);
});
