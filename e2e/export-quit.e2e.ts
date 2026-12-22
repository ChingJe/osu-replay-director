// End-to-end check of closing the application while a video is being made: the question names the
// video, "Cancel" keeps it going, and "Quit anyway" stops it and leaves the waiting one in the
// queue, paused at the next start. The render window is stood in for (see `export-worker.ts`).
import type { ExportWork } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportWorker } from './export-worker.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';

const QUESTION = 'dialog[data-dialog="quit-running"]';

let launched: LaunchedApp;
let page: Page;

async function queueExport(): Promise<void> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
}

/** Closes the window as the user does, and waits for the question. */
async function closeWindow(): Promise<string> {
  await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await page.waitForSelector(`${QUESTION}[open]`, { timeout: 30_000 });
  return (await page.textContent(QUESTION)) ?? '';
}

const states = async () => (await invoke(page, 'export.queue', {})).items.map((item) => item.state);

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

describe('closing the application while a video is made', () => {
  it('names the video, and goes on making it when the answer is Cancel', async () => {
    await queueExport();
    await queueExport();
    const work = await exportWorker<ExportWork | null>(launched.app, 'exportWorker.next', {});
    expect(work).not.toBeNull();
    const { items } = await invoke(page, 'export.queue', {});
    const text = await closeWindow();
    expect(text).toContain('1 export will be stopped');
    expect(text).toContain(`“${items[0]!.title}” is still being made.`);
    expect(text).toContain('Exports that are waiting stay in the queue');
    await page.click(`${QUESTION} [data-action="cancel"]`);
    await page.waitForSelector(QUESTION, { state: 'detached' });
    expect(await states()).toEqual(['running', 'queued']);
  });

  it('stops it on Quit anyway, and keeps the waiting one for the next start, paused', async () => {
    await closeWindow();
    const closed = launched.app.waitForEvent('close', { timeout: 60_000 });
    await page.click(`${QUESTION} [data-action="confirm"]`);
    await closed;
    launched = await launched.restart();
    page = launched.page;
    await page.waitForSelector('#beatmap-sets', { timeout: 60_000 });
    expect(await states()).toEqual(['cancelled', 'queued']);
    expect((await invoke(page, 'export.queue', {})).paused).toBe(true);
  });

  it('asks nothing when exports only wait', async () => {
    const closed = launched.app.waitForEvent('close', { timeout: 60_000 });
    await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await closed;
  });
});
