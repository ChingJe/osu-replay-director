// Helpers for the media library window in e2e tests.
import type { Page } from 'playwright';

export const LIBRARY = 'dialog[data-dialog="media-library"]';
export const libraryFile = (key: string): string => `${LIBRARY} [data-library-file="${key}"]`;
export const libraryAction = (action: string): string =>
  `${LIBRARY} [data-library-action="${action}"]`;

/** Opens the window from the studio's Media tab and waits for its rows. */
export async function openLibraryFromMedia(page: Page): Promise<void> {
  await page.click('[data-media-import]');
  await page.waitForSelector(`${LIBRARY}[open] [data-library-file]`);
}

/** Selects the files `keys` and no others. */
export async function selectFiles(page: Page, keys: readonly string[]): Promise<void> {
  const all = `${LIBRARY} input[data-library-all]`;
  await page.check(all);
  await page.uncheck(all);
  for (const key of keys) await page.click(libraryFile(key), { modifiers: ['Control'] });
}

/** Closes the window with its Close button. */
export async function closeLibrary(page: Page): Promise<void> {
  await page.click(`${LIBRARY} [data-action="cancel"]`);
  await page.waitForSelector(LIBRARY, { state: 'detached' });
}

/** Puts the files `keys` of the library in the project: open the window, select, Add to project, close. */
export async function addFromLibrary(page: Page, keys: readonly string[]): Promise<void> {
  await openLibraryFromMedia(page);
  await selectFiles(page, keys);
  await page.click(libraryAction('add'));
  await closeLibrary(page);
}
