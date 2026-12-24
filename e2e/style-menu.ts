// The "+" next to Style opens a menu: import a style pack, or make or open a style folder.
import type { Page } from 'playwright';
import { waitForInspector } from './inspector.ts';

/** The items of the menu (`data-item`). */
export type StyleMenuItem = 'import-style-pack' | 'new-style-folder' | 'open-style-folder';

/**
 * Opens the menu of the "+" of the Style section (the one inside `within`, a selector, when the
 * page has more than one) and chooses `item`.
 */
export async function chooseStyleMenuItem(
  page: Page,
  item: StyleMenuItem,
  within = '',
): Promise<void> {
  await page.click(`${within} [data-studio="style-menu"]`.trim());
  await page.click(`[data-item="${item}"]`);
}

const INSPECTOR = '[data-studio="inspector"]';
const FOLD = `${INSPECTOR} [data-studio="fold-style"]`;

/** Opens the Inspector's Style picker (or folds it) when it is not so already. */
export async function setStylesOpen(page: Page, open: boolean): Promise<void> {
  await waitForInspector(page);
  await page.waitForSelector(FOLD);
  if ((await page.getAttribute(FOLD, 'aria-expanded')) !== String(open)) await page.click(FOLD);
  await page.waitForSelector(`${FOLD}[aria-expanded="${open}"]`);
}

/** Clicks the tile of `styleId` in the Inspector, which folded shows the style in use alone. */
export async function clickStyle(page: Page, styleId: string): Promise<void> {
  await setStylesOpen(page, true);
  await page.click(`${INSPECTOR} [data-style="${styleId}"]`);
}
