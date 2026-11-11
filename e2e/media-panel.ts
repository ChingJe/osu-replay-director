// Helpers of the end-to-end tests that bring a file into a project through the Media tab's
// "Add file…" (the open dialog, then the import panel) and put it on the timeline from its row.
import type { Page } from 'playwright';
import { answerImportDialog } from './launch.ts';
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

/** Adds `file` through the panel as it offers (copying it into the library). */
export async function addFileThroughPanel(launched: LaunchedApp, file: string): Promise<void> {
  await openImportPanel(launched, [file]);
  await confirmImportPanel(launched.page);
}

/** Puts the file `name` of the Media tab on the timeline with its row's Add button. */
export async function putRowOnTimeline(page: Page, name: string): Promise<void> {
  const row = page.locator('[data-media]', { hasText: name }).first();
  await row.waitFor();
  await row.hover();
  await row.locator('[data-media-use]').click();
}
