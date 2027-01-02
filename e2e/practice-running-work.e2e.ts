// End-to-end check of a practice beside work of the user's that is still running: closing the window
// while the page loads for the practice asks about their export.
import type { ExportWork } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportWorker } from './export-worker.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { reloaded } from './practising.ts';
import { openAutoStudio } from './studio-elements.ts';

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
  }, 180_000);
});
