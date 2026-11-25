// End-to-end check of what moving the library does when a file in it is held open by another
// program (a media player, a virus scanner), which on Windows keeps the file from being copied or
// renamed: the move says a file is in use and that nothing was moved, the library stays where it
// was and lists the same, and once the file is let go the same move works. Only Windows locks
// files that are open, so the test is skipped elsewhere. Deleted items go to a folder of the
// test instead of the system's trash.
import { existsSync } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOLDS_LOCK, NO_LOCK_REASON, holdFileOpen } from '../test-support/file-hold.ts';
import type { FileHold } from '../test-support/file-hold.ts';
import { makeFakeLibrary } from './fake-library.ts';
import { answerImportDialog, importFiles, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

const SET_COUNT = 3;
const LOCATION_DIALOG = 'dialog[data-dialog="library-location"]';
const LOCATION_ROW = '[data-setting="library-location"]';

let launched: LaunchedApp;
let page: Page;
let defaultDir: string;
let hold: FileHold | null = null;

/** The sets and replays the library lists, without the values computed in the background. */
function lists(): Promise<unknown> {
  return page.evaluate(async () => {
    const ord = window.ord!;
    const sets = await ord.invoke('library.listBeatmapSets', {});
    const replays = await ord.invoke('library.listReplays', {});
    if (!sets.ok || !replays.ok) throw new Error('A list could not be read.');
    return {
      sets: sets.value.map((set) => ({
        ...set,
        difficulties: set.difficulties.map(({ starRating: _stars, ...rest }) => rest),
      })),
      replays: replays.value.map(({ starRating: _stars, pp: _pp, ...rest }) => rest),
    };
  });
}

/** The library folder the settings show. */
async function shownFolder(): Promise<string | null> {
  return page.textContent(`${LOCATION_ROW} [data-field="path"]`);
}

/** Chooses `folder` in the library's move dialog and waits until the dialog has checked it. */
async function chooseTarget(folder: string): Promise<void> {
  await answerImportDialog(launched.app, [folder]);
  await page.click(`${LOCATION_ROW} [data-action="change-library"]`);
  await page.waitForSelector(`${LOCATION_DIALOG}[open] .move-check__ok`);
}

beforeAll(async () => {
  let library: Awaited<ReturnType<typeof makeFakeLibrary>>;
  launched = await launchApp(
    async ({ tempDir }) => {
      library = await makeFakeLibrary(path.join(tempDir, 'picked'), SET_COUNT);
    },
    ({ tempDir }) => {
      const data = path.join(tempDir, 'xdg');
      defaultDir = path.join(data, 'osu-replay-director', 'library');
      // An empty ORD_DATA_DIR does not fix the folder: the default one under the test's folder.
      return { ORD_DATA_DIR: '', XDG_DATA_HOME: data, LOCALAPPDATA: data };
    },
  );
  page = launched.page;
  await page.setViewportSize({ width: 1440, height: 900 });
  const result = await importFiles(page, [
    ...library!.sets.map((set) => set.archive),
    ...library!.replays,
  ]);
  expect(result.ok).toBe(true);
  await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT}"]`, { timeout: 60_000 });
  await page.click('#settings-button');
  await page.click('[data-category="library"]');
  await page.waitForSelector(`${LOCATION_ROW} [data-field="library-facts"]`);
}, 180_000);

afterAll(async () => {
  await hold?.release();
  await launched?.close();
});

describe.skipIf(!HOLDS_LOCK)(
  `moving the library while a file in it is open (${NO_LOCK_REASON})`,
  () => {
    it('says a file is in use, moves nothing, and the library stays usable', async () => {
      const before = await lists();
      const songs = path.join(defaultDir, 'songs');
      const setFolder = path.join(songs, (await readdir(songs))[0]!);
      const file = path.join(setFolder, (await readdir(setFolder))[0]!);
      const target = path.join(launched.tempDir, 'new-place');
      await mkdir(target, { recursive: true });
      hold = await holdFileOpen(file);
      await chooseTarget(target);
      await page.click(`${LOCATION_DIALOG} [data-action="move"]`);
      const toast = page.locator('.toast', { hasText: 'in use' }).first();
      await toast.waitFor({ timeout: 60_000 });
      expect(await toast.textContent()).toContain('nothing was moved');
      // The library is where it was, whole, and what is left of the attempt is gone from the target.
      expect(await shownFolder()).toBe(defaultDir);
      expect(existsSync(file)).toBe(true);
      expect(await readdir(target)).toEqual([]);
      expect(await lists()).toEqual(before);
      const info = await page.evaluate(() => window.ord!.invoke('app.info', {}));
      expect(info.ok && info.value.dataDir).toBe(defaultDir);
    });

    // Continues the test before: its location dialog is still open with the target chosen and the
    // file still held.
    it('moves once the file is let go', async () => {
      const before = await lists();
      await hold!.release();
      hold = null;
      await page.click(`${LOCATION_DIALOG} [data-action="move"]`);
      await page.waitForFunction(
        ({ selector, folder }) =>
          document.querySelector(`${selector} [data-field="path"]`)?.textContent !== folder,
        { selector: LOCATION_ROW, folder: defaultDir },
        { timeout: 60_000 },
      );
      expect(await lists()).toEqual(before);
      expect(existsSync(path.join(defaultDir, 'songs'))).toBe(false);
    });

    it('logged no console errors', () => {
      // The refused move is logged by the page as an error: that is the one expected.
      const unexpected = launched.consoleErrors.filter((text) => !/in use|IN_USE/i.test(text));
      expect(unexpected).toEqual([]);
    });
  },
);
