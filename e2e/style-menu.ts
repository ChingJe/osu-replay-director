// The "+" next to Style opens a menu: import a style pack, or make or open a style folder.
import type { Page } from 'playwright';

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
