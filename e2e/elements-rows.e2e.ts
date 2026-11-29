// End-to-end check of the rows of the studio's Elements tab, as the Media tab's rows are: a click
// selects a row and adds nothing; a double click, the row's + button and Enter add the element;
// a drag still places it. The tab lists the element types that have no clip on the timeline. A synthetic map played by Auto, with the "No HUD" layout preset so that
// the built-in elements are all rows to add.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio, savedElementClips } from './studio-elements.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const row = (type: string) => `[data-studio="library"] [data-add="${type}"]`;

/** The types of the element clips on the time line of the saved project. */
async function elementIds(): Promise<string[]> {
  return (await savedElementClips(page)).map((clip) => clip.type);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.click('[data-tab="layouts"]');
  await page.click('[data-layout-preset="builtin:no-hud"]');
  await page.waitForSelector('[data-layout-preset="builtin:no-hud"][aria-pressed="true"]');
  await page.click('[data-tab="elements"]');
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('a row of the Elements tab', () => {
  it('lists the element types that are not in the video under "Not in the video"', async () => {
    const library = page.locator('[data-studio="library"]');
    expect(await library.textContent()).toContain('Not in the video');
    // The element types without a clip are rows to add; the person's own ones come first.
    expect(await library.locator('[data-add="pp"]').count()).toBe(1);
    expect(await library.textContent()).toContain('Your own');
  });

  it('is selected by a click, which adds nothing', async () => {
    const before = await elementIds();
    expect(before).not.toContain('pp');
    await page.click(row('pp'));
    expect(await page.getAttribute(row('pp'), 'data-selected')).toBe('true');
    await page.click(row('leaderboard'));
    expect(await page.getAttribute(row('leaderboard'), 'data-selected')).toBe('true');
    expect(await page.getAttribute(row('pp'), 'data-selected')).toBe('false');
    await saveShot(page, 'elements-row-selected');
    await quietFor(700);
    expect(await elementIds()).toEqual(before);
  });

  it('is added by a double click', async () => {
    await page.dblclick(row('pp'));
    await expect.poll(elementIds).toContain('pp');
  });

  it('is added by its + button', async () => {
    expect(await elementIds()).not.toContain('leaderboard');
    await page.hover(row('leaderboard'));
    await page.click(`${row('leaderboard')} [data-add-use]`);
    await expect.poll(elementIds).toContain('leaderboard');
  });

  it('is added by Enter while it has the focus', async () => {
    expect(await elementIds()).not.toContain('mapInfo');
    await page.focus(row('mapInfo'));
    await page.keyboard.press('Enter');
    await expect.poll(elementIds).toContain('mapInfo');
  });

  it('moves between rows with the arrow keys and is added by Space', async () => {
    await page.focus('[data-studio="library"] [data-add]');
    const start = await page.evaluate(
      () => document.activeElement?.closest('.studio-addable')?.textContent ?? null,
    );
    await page.keyboard.press('ArrowDown');
    const focused = await page.evaluate(
      () => document.activeElement?.closest('.studio-addable')?.textContent ?? null,
    );
    expect(focused).not.toBe(start);
    expect(focused).not.toBeNull();
    const before = await elementIds();
    await page.keyboard.press('Space');
    await expect.poll(async () => (await elementIds()).length).toBe(before.length + 1);
  });
});
