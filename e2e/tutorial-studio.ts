import type { Page } from 'playwright';
import { expect } from 'vitest';
import { invoke } from './launch.ts';
import { reloaded } from './practising.ts';
import { cardShown } from './tutorial-card.ts';

export async function leaveTutorial(
  page: Page,
  button = '[data-action="practice-leave"]',
): Promise<void> {
  const { practising } = await invoke(page, 'practice.state', {});
  if (!practising) return;
  const navigated = page.waitForEvent('framenavigated');
  await page.click(button);
  await navigated;
  await reloaded(page);
}

/** The project without its loudness, which is measured while the page is idle. */
export const studioProject = (page: Page): Promise<unknown> =>
  page.evaluate(() => {
    const { loudness: _measured, ...project } = window.__ordTestProject!()!.project as {
      loudness: unknown;
    };
    return project;
  });

/** Clicks the ruler at the share `at` of what is shown of it. */
export async function atRuler(page: Page, at: number): Promise<void> {
  const box = (await page.locator('[data-lane="ruler"]').boundingBox())!;
  await page.mouse.click(box.x + box.width * at, box.y + box.height / 2);
}

export async function choosePlatform(page: Page, listOpen: () => Promise<void>): Promise<void> {
  const areas = '[data-select="platform-areas"]';
  await page.click(`${areas} button`);
  await listOpen();
  await page.click(`${areas} [data-value="all"]`);
}

/** Presses a tool of the timeline's bar, in the menu of the rest when the bar has no room for it. */
export async function pressTool(page: Page, tool: string, name: string): Promise<void> {
  const button = page.locator(`[data-studio="${tool}"]`);
  const says = async (text: string): Promise<void> => {
    await page.waitForSelector(`.tour-card:has-text("${text}")`);
    expect(await cardShown(page)).toMatchObject({
      outside: false,
      overTarget: false,
      underMenu: false,
      rings: 1,
      ringsOnTop: 1,
    });
  };
  if (await button.isVisible()) {
    await says(`Press ${name}`);
    await button.click();
    return;
  }
  await says(`Press More tools, then ${name}.`);
  await page.click('[data-studio="more"]');
  await says(`Press ${name}:`);
  await page.click(`[role="menu"] [data-item="${tool}"]`);
}
