// What the studio's top bar must keep whole on a narrow window.
import type { Page } from 'playwright';
import { expect } from 'vitest';
import { waitForStableLayout } from './layout.ts';

const NAME = '[data-studio="project-name"]';
/** A longer name is cut, but never to less than this, px. */
const LEAST_NAME = 100;
/** What `No mods` takes; longer mods are cut, but never to less, px. */
const LEAST_MODS = 48;

/** Checks the bar at the window's size now; `what` says in a failure which state it is in. */
export async function expectWholeBar(page: Page, what: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-top', '[data-studio="save-status"]']);
  const bar = await page.locator('.playback-top').evaluate((node, nameButton) => {
    const box = (selector: string) => node.querySelector(selector)?.getBoundingClientRect();
    const text = node.querySelector(`${nameButton} .studio-project__text`)!;
    const right = node.getBoundingClientRect().right;
    const mods = node.querySelector('.auto-mods .select__btn .val');
    return {
      over: node.scrollWidth - node.clientWidth,
      exportWidth: box('.playback-export')?.width ?? 0,
      exportOver: (box('.playback-export')?.right ?? Infinity) - right,
      name: box(nameButton)!.width,
      nameCut: text.scrollWidth > text.clientWidth,
      mods: mods?.getBoundingClientRect().width ?? null,
      modsCut: mods != null && mods.scrollWidth > mods.clientWidth,
    };
  }, NAME);
  expect(bar.over, `${what}: the bar overflows`).toBeLessThanOrEqual(1);
  expect(bar.exportWidth, `${what}: Export has no room`).toBeGreaterThan(20);
  expect(bar.exportOver, `${what}: Export is off the bar`).toBeLessThanOrEqual(0);
  if (bar.nameCut) expect(bar.name, `${what}: the name`).toBeGreaterThanOrEqual(LEAST_NAME);
  if (bar.modsCut) expect(bar.mods, `${what}: the mods`).toBeGreaterThanOrEqual(LEAST_MODS);
}
