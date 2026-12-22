// A library folder the user chose that is not there when the application starts (a drive that is
// not connected): the default library opens with a notice that stays, the choice is kept, and
// "Try again" opens the chosen folder once it is there, without a restart.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeFakeLibrary } from './fake-library.ts';
import type { FakeLibrary } from './fake-library.ts';
import { importFiles, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';

const NOTICE = '[data-notice="missing-library"]';

let launched: LaunchedApp;
let page: Page;
let picked: FakeLibrary;
let chosen: string;
let settingsFile: string;
let settingsText: string;

beforeAll(async () => {
  launched = await launchApp(
    async ({ tempDir }) => {
      picked = await makeFakeLibrary(path.join(tempDir, 'picked'), 1);
      chosen = path.join(tempDir, 'drive', 'My library');
      settingsFile = path.join(tempDir, 'user-data', 'app-settings.json');
      settingsText = JSON.stringify({ version: 1, libraryDir: chosen });
      await mkdir(path.dirname(settingsFile), { recursive: true });
      await writeFile(settingsFile, settingsText);
    },
    ({ tempDir }) => {
      const data = path.join(tempDir, 'xdg');
      // An empty ORD_DATA_DIR does not fix the folder, so that the setting counts.
      return { ORD_DATA_DIR: '', XDG_DATA_HOME: data, LOCALAPPDATA: data };
    },
  );
  page = launched.page;
  await page.setViewportSize({ width: 1440, height: 900 });
});

afterAll(async () => {
  await launched?.close();
});

it('says that the folder is missing until it is there again and opened', async () => {
  await page.waitForSelector(`${NOTICE} [data-action="retry-library"]`);
  expect(await page.textContent(`${NOTICE} [data-field="missing-folder"]`)).toBe(chosen);
  expect(await page.textContent(NOTICE)).toContain('imports go there');
  const [notice, list] = await page.evaluate(
    (selector) =>
      [selector, '.library-footer'].map((each) => {
        const box = document.querySelector(each)!.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, right: box.right };
      }),
    `${NOTICE} > *`,
  );
  expect(notice!.bottom).toBeLessThan(list!.top);
  expect(notice!.right).toBeLessThanOrEqual(1440);

  // What is imported meanwhile is in the default library, and the notice stays.
  expect((await importFiles(page, [picked.sets[0]!.archive])).ok).toBe(true);
  await page.waitForSelector('#beatmap-sets[data-count="1"]', { timeout: 60_000 });
  await saveShot(page, 'library-missing-folder');

  await page.click(`${NOTICE} [data-action="library-location"]`);
  await page.waitForSelector('[data-setting="library-location"] [data-field="library-facts"]');
  await page.click('[data-settings="close"]');

  await page.click(`${NOTICE} [data-action="retry-library"]`);
  await page.waitForSelector('.toast--warning:has-text("still not there")');
  expect(await page.isEnabled(`${NOTICE} [data-action="retry-library"]`)).toBe(true);
  expect(await readFile(settingsFile, 'utf8')).toBe(settingsText);

  // The drive is connected.
  for (const folder of ['songs', 'skins', 'replays']) {
    await mkdir(path.join(chosen, folder), { recursive: true });
  }
  await page.click(`${NOTICE} [data-action="retry-library"]`);
  await page.waitForFunction(
    (folder) => document.querySelector('[data-field="dataDir"]')?.textContent === folder,
    chosen,
  );
  expect(await page.locator(`${NOTICE} > *`).count()).toBe(0);
  const sets = await page.evaluate(() => window.ord!.invoke('library.listBeatmapSets', {}));
  expect(sets).toMatchObject({ ok: true, value: [] });
  expect(await readFile(settingsFile, 'utf8')).toBe(settingsText);
});
