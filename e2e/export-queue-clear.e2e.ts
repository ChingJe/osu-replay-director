// End-to-end check of "Clear finished" in the export queue panel: after exports have ended
// (here: cancelled while the queue is paused, so nothing renders), one click removes the
// finished rows and keeps the job that is still queued.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

/** Queues one export through the dialog with its defaults. */
async function queueExport(): Promise<void> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

describe('the export queue panel', () => {
  it('clears the finished jobs with one click and keeps the queued one', async () => {
    await invoke(page, 'export.setPaused', { paused: true });
    for (let n = 0; n < 3; n++) await queueExport();
    const { items } = await invoke(page, 'export.queue', {});
    expect(items.map((item) => item.state)).toEqual(['queued', 'queued', 'queued']);
    for (const item of items.slice(0, 2)) await invoke(page, 'export.cancel', { id: item.id });
    await page.click('#export-queue-button');
    await page.waitForSelector('.queue-item[data-state="cancelled"]');
    expect(await page.locator('.queue-item').count()).toBe(3);
    await saveShot(page, 'export-queue-clear.png');
    await page.click('[data-queue-action="clear"]');
    await page.waitForSelector('.queue-item[data-state="cancelled"]', { state: 'detached' });
    expect(await page.locator('.queue-item').count()).toBe(1);
    expect(await page.getAttribute('.queue-item', 'data-state')).toBe('queued');
    // Nothing finished is left to clear.
    expect(await page.locator('[data-queue-action="clear"]').isVisible()).toBe(false);
    const rest = await invoke(page, 'export.queue', {});
    expect(rest.items.map((item) => item.state)).toEqual(['queued']);
    await invoke(page, 'export.cancel', { id: rest.items[0]!.id });
  });
});
