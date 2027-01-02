import type { Page } from 'playwright';
import { expect } from 'vitest';
import { loadingPageHasLeft } from './launch.ts';

export async function reloaded(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForFunction(loadingPageHasLeft, undefined, { timeout: 30_000 });
}

/** Starts a practice from the page, of the tutorial `tour` when it is given, and gives how long it took until the sample library, or the studio on a sample, showed, ms. */
export async function practise(page: Page, tour?: string): Promise<number> {
  const startedAt = performance.now();
  const navigated = page.waitForEvent('framenavigated');
  const refused = await page.evaluate((id) => window.__ordTestPractise!(id), tour);
  expect(refused).toBeNull();
  await navigated;
  await reloaded(page);
  await page.waitForSelector('#beatmap-sets[data-count="2"], [data-studio="monitor"]', {
    timeout: 30_000,
  });
  return Math.round(performance.now() - startedAt);
}
