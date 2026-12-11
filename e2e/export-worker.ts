// Helpers that stand in for the render window of an export: the app runs with
// `ORD_TEST_EXPORT_WORKER=1`, and these call the `exportWorker.*` channels from its main process.
import type { ExportJob, ExportWork, IpcResult } from '@ord/core';
import type { ElectronApplication, Page } from 'playwright';
import { expect } from 'vitest';

/** Calls a render window channel from the main process, as the render window would. */
export async function exportWorker<T>(
  app: ElectronApplication,
  channel: string,
  request: Record<string, unknown>,
): Promise<T> {
  const result = (await app.evaluate(
    (_electron, [name, body]) =>
      (
        globalThis as unknown as {
          ordTestExportWorker: (channel: string, request: unknown) => Promise<unknown>;
        }
      ).ordTestExportWorker(name, body),
    [channel, request] as const,
  )) as IpcResult<T>;
  if (!result.ok) throw new Error(`${channel}: ${result.error.code} ${result.error.message}`);
  return result.value;
}

/** Queues an export of what the player shows and returns the job the render window would get. */
export async function exportedJob(page: Page, app: ElectronApplication): Promise<ExportJob> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const work = await exportWorker<ExportWork | null>(app, 'exportWorker.next', {});
  expect(work).not.toBeNull();
  await exportWorker(app, 'exportWorker.fail', { id: work!.id, message: 'Stopped by the test.' });
  return work!.job;
}
