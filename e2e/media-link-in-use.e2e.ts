// End-to-end check of the files that cannot be linked because another program is using them,
// through the import panel of the Media tab: a recording that is still being written (its
// modification time is a moment ago) cannot be linked, the panel says why and copies instead;
// and, on Windows, where an open file can be locked against everyone else, a file another
// program holds open is reported as in use and imports once it is let go.
import { mkdir, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { HOLDS_LOCK, NO_LOCK_REASON, holdFileOpen } from './file-hold.ts';
import type { FileHold } from './file-hold.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { PANEL, closeOpenDialogs, openImportPanel } from './media-panel.ts';
import { openAutoStudio } from './studio-elements.ts';
import { makeVideo } from './test-videos.ts';

let launched: LaunchedApp;
let page: Page;
let source: string;
let hold: FileHold | null = null;

/** A copy of the test video in `name`, modified `ageMs` ago (a recording that ended, or one still going). */
async function recording(name: string, ageMs: number): Promise<string> {
  const file = path.join(launched.tempDir, 'captures', name);
  // Not `copyFile`: on Windows a copy keeps the time of its source.
  await writeFile(file, await readFile(source));
  const then = new Date((await stat(file)).mtimeMs - ageMs);
  await utimes(file, then, then);
  return file;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
  await mkdir(path.join(launched.tempDir, 'captures'), { recursive: true });
  source = path.join(launched.tempDir, 'source.mp4');
  makeVideo(source, ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], ['-c:a', 'aac']);
}, 180_000);

// A test that failed must not leave the panel over the page, or a file held, for the next.
afterEach(async () => {
  await hold?.release();
  hold = null;
  if (page) await closeOpenDialogs(page).catch(() => undefined);
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('files another program is using', () => {
  it('does not link a recording that is still being written, and says why', async () => {
    const file = await recording('still-recording.mp4', 0);
    await openImportPanel(launched, [file]);
    expect(await page.locator(`${PANEL} [data-store="link"]`).isDisabled()).toBe(true);
    expect(await page.locator(`${PANEL} [data-store="copy"]`).isChecked()).toBe(true);
    expect(await page.textContent(`${PANEL} .ip-store__why`)).toContain('still being written');
    await closeOpenDialogs(page);
  });

  it('links the same recording once it has ended', async () => {
    const file = await recording('ended-recording.mp4', 60_000);
    await openImportPanel(launched, [file]);
    expect(await page.locator(`${PANEL} [data-store="link"]`).isDisabled()).toBe(false);
    expect(await page.locator(`${PANEL} .ip-store__why`).count()).toBe(0);
    await closeOpenDialogs(page);
  });

  describe.skipIf(!HOLDS_LOCK)(`a file held open (${NO_LOCK_REASON})`, () => {
    it('says the file is in use, and imports it once it is let go', async () => {
      const file = await recording('held-recording.mp4', 60_000);
      hold = await holdFileOpen(file);
      await answerImportDialog(launched.app, [file]);
      await page.click('[data-media-add="file"]');
      // The app answers with the panel or a message; either must say the file is in use.
      const inUse = /in use|used by another program/i;
      const said = async (): Promise<string> =>
        page
          .locator(`${PANEL}, .toast`)
          .allTextContents()
          .then((texts) => texts.join(' | '));
      // `until` names the last text the app showed when it never matches.
      await untilValue(said, (text) => inUse.test(text), { timeoutMs: 30_000, intervalMs: 200 });
      expect(await page.locator(`${PANEL} [data-action="confirm"]`).count()).toBe(0);
      await closeOpenDialogs(page);
      await hold.release();
      hold = null;
      await openImportPanel(launched, [file]);
      expect(await page.locator(`${PANEL} [data-store="link"]`).isDisabled()).toBe(false);
      await closeOpenDialogs(page);
    });
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
