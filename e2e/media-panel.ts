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
 * Waits until the page has finished reading a file it was just given, which it does to draw the
 * picture of its Media row: the row shows the file as there (its state `ok`, not missing, no
 * "Indexing…" in its detail), and then its picture is made or has failed (`data-thumb` is not
 * `loading`). While the reading goes on, the page asks for the file's bytes (`ord://asset/…`), and
 * a file that is taken away at that moment answers 404, which the console reports. A sound or a
 * picture has nothing to wait for here. Call it before a test moves, renames or deletes a linked file.
 */
export async function untilFileRead(row: Locator): Promise<void> {
  const seen: string[] = [];
  const look = async (): Promise<string> => {
    const now = await lookAtFile(row);
    if (seen.at(-1) !== now) seen.push(now);
    return now;
  };
  await untilValue(look, (now) => now === 'read', { timeoutMs: 20_000, intervalMs: 50 }).catch(
    (error: Error) => {
      throw new Error(
        `Waiting for the file of the row to be read: ${error.message} (seen: ${seen.join(' > ')})`,
      );
    },
  );
}

/** What the row of a file says about the page reading it: `read` when it is done. */
async function lookAtFile(row: Locator): Promise<string> {
  if ((await row.count()) === 0) return 'the row is not there';
  const [missing, state, kind, detail] = await Promise.all([
    row.getAttribute('data-missing'),
    row.getAttribute('data-state'),
    row.getAttribute('data-kind'),
    row.locator('.studio-media__detail').textContent(),
  ]);
  if (missing !== 'false' || state !== 'ok')
    return `the row is ${missing === 'true' ? 'missing' : state}`;
  if ((detail ?? '').includes('Indexing…')) return 'the file is being indexed';
  // Only a video has a picture made from its bytes (a sound has a note, a picture is drawn by the browser).
  if (kind !== 'video') return 'read';
  const picture = row.locator('[data-thumb]');
  if ((await picture.count()) === 0) return 'the row has no picture yet';
  const made = await picture.first().getAttribute('data-thumb');
  return made === 'loading' ? 'the picture is loading' : 'read';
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
