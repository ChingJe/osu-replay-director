// Helpers of the end-to-end tests that bring a file into a project through the Media tab's
// "Add file…" (the open dialog, then the import panel) and put it on the timeline from its row.
import type { Locator, Page } from 'playwright';
import { answerImportDialog } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';

/** The import panel's dialog. */
export const PANEL = 'dialog[data-dialog="import-panel"]';

/** Opens the import panel for `files` with Add file… (the Media tab must be showing). */
export async function openImportPanel(launched: LaunchedApp, files: string[]): Promise<void> {
  await answerImportDialog(launched.app, files);
  await launched.page.click('[data-media-add="file"]');
  await launched.page.waitForSelector(PANEL);
  await launched.page.waitForSelector(`${PANEL} [data-action="confirm"]`);
}

/** Confirms the open panel and waits until it is gone. */
export async function confirmImportPanel(page: Page): Promise<void> {
  await page.click(`${PANEL} [data-action="confirm"]:not([disabled])`);
  await page.waitForSelector(PANEL, { state: 'detached' });
}

/**
 * Adds `file` through the panel as it offers. The panel links a file by default unless it was
 * changed in the last few seconds (then it may still be being written, so it copies), which makes
 * the outcome depend on how long the test took to get here; pass `store` to say which one.
 */
export async function addFileThroughPanel(
  launched: LaunchedApp,
  file: string,
  store?: 'copy' | 'link',
): Promise<void> {
  await openImportPanel(launched, [file]);
  if (store !== undefined) await launched.page.locator(`${PANEL} [data-store="${store}"]`).check();
  await confirmImportPanel(launched.page);
}

/** Puts the file `name` of the Media tab on the timeline with its row's Add button. */
export async function putRowOnTimeline(page: Page, name: string): Promise<void> {
  const row = page.locator('[data-media]', { hasText: name }).first();
  await row.waitFor();
  await row.hover();
  await row.locator('[data-media-use]').click();
}

/**
 * Waits until the page has finished what it does with a file it was just given, which is to read
 * it for the picture of its Media row: while that goes on, the page asks for the file's bytes
 * (`ord://asset/…`), and a file that is taken away at that moment answers 404, which the console
 * reports. A row of a sound has no picture to make. Call it before a test moves, renames or
 * deletes a linked file the page may still be reading.
 */
export async function untilFileRead(row: Locator): Promise<void> {
  await row.waitFor();
  const picture = row.locator('[data-thumb]');
  await untilValue(
    async () =>
      (await picture.count()) === 0 ? 'none' : await picture.first().getAttribute('data-thumb'),
    (state) => state !== 'loading',
    { timeoutMs: 20_000, intervalMs: 50 },
  );
}

/** Waits (up to a second) until no dialog of `open` is left; a dialog that refuses to close is not an error here. */
const closed = (open: Locator): Promise<void> =>
  untilValue(
    () => open.count(),
    (count) => count === 0,
    { timeoutMs: 1000, intervalMs: 25 },
  ).then(
    () => undefined,
    () => undefined,
  );

/**
 * Closes every dialog still open (the import panel, a relink or removal question…), so a test
 * that failed halfway cannot leave one over the page for the tests after it. Escape is tried
 * first, then the dialog's own close button; a dialog that refuses to close is left alone.
 */
export async function closeOpenDialogs(page: Page): Promise<void> {
  const open = page.locator('dialog[open]');
  for (let attempt = 0; attempt < 6 && (await open.count()) > 0; attempt++) {
    await page.keyboard.press('Escape');
    await closed(open);
    if ((await open.count()) === 0) return;
    await open
      .last()
      .locator('.dialog__head button')
      .first()
      .click({ timeout: 1000 })
      .catch(() => undefined);
    await closed(open);
  }
}
