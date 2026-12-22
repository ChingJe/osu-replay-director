// The library folder the user chose cannot be opened when the application starts (its drive is not
// connected, or the file that names it is damaged): the default library opens with a notice that
// stays and the choice is kept, until "Try again" opens the chosen folder without a restart, or a
// reset gives it up. A library that lies in an osu! folder opens with such a notice until it is
// moved out, and one that would write among osu!'s own files does not open, or is not written to
// when osu! is found only later.
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterEach, expect, it } from 'vitest';
import { makeFakeLibrary } from './fake-library.ts';
import { answerImportDialog, importFiles, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';

const NOTICE = '[data-notice="library"]';
const LOCATION = '[data-setting="library-location"]';

let launched: LaunchedApp | undefined;

afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/** Starts the app with `text` in the settings file that names the library. */
async function launchWith(
  text: (tempDir: string) => string | Promise<string>,
  osu = '',
): Promise<{ page: Page; tempDir: string; settingsFile: string }> {
  launched = await launchApp(
    async ({ tempDir }) => {
      await mkdir(path.join(tempDir, 'user-data'), { recursive: true });
      await writeFile(path.join(tempDir, 'user-data', 'app-settings.json'), await text(tempDir));
    },
    ({ tempDir }) => {
      const data = path.join(tempDir, 'xdg');
      // An empty ORD_DATA_DIR does not fix the folder, so that the setting counts.
      const stable = osu === '' ? {} : { ORD_STABLE_PATH: path.join(tempDir, osu) };
      return { ORD_DATA_DIR: '', XDG_DATA_HOME: data, LOCALAPPDATA: data, ...stable };
    },
  );
  const { page, tempDir } = launched;
  await page.setViewportSize({ width: 1440, height: 900 });
  return { page, tempDir, settingsFile: path.join(tempDir, 'user-data', 'app-settings.json') };
}

it('says that the folder is missing until it is there again and opened', async () => {
  const chosenIn = (tempDir: string) => path.join(tempDir, 'drive', 'My library');
  const { page, tempDir, settingsFile } = await launchWith((dir) =>
    JSON.stringify({ version: 1, libraryDir: chosenIn(dir) }),
  );
  const chosen = chosenIn(tempDir);
  const settingsText = await readFile(settingsFile, 'utf8');
  const picked = await makeFakeLibrary(path.join(tempDir, 'picked'), 1);
  await page.waitForSelector(`${NOTICE} [data-action="retry-library"]`);
  expect(await page.textContent(`${NOTICE} [data-field="problem-path"]`)).toBe(chosen);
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
  await saveShot(page, 'library-problem-missing');

  await page.click(`${NOTICE} [data-action="library-location"]`);
  await page.waitForSelector(`${LOCATION} [data-library-problem="missing"]`);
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

it('says that the file that names the folder is damaged until a reset gives it up', async () => {
  const { page, settingsFile } = await launchWith(() => '{"version":1,"libr');
  await page.waitForSelector(`${NOTICE} [data-library-problem="damaged"]`);
  expect(await page.textContent(`${NOTICE} [data-field="problem-path"]`)).toBe(
    `${settingsFile}.damaged`,
  );
  expect(await page.locator(`${NOTICE} [data-action="retry-library"]`).count()).toBe(0);
  await page.click(`${NOTICE} [data-action="library-location"]`);
  await page.waitForSelector(`${LOCATION} [data-library-problem="damaged"]`);
  // What the notice asks for can be done at once.
  await page.waitForSelector('[data-action="use-library-folder"]:enabled');
  await saveShot(page, 'library-problem-settings');
  await page.click(`${LOCATION} [data-action="reset-library"]`);
  await page.waitForSelector(`${LOCATION} [data-library-problem]`, { state: 'detached' });
  await page.waitForSelector(`${NOTICE} > *`, { state: 'detached' });
  expect(JSON.parse(await readFile(settingsFile, 'utf8'))).toEqual({ version: 1 });
  expect(await readFile(`${settingsFile}.damaged`, 'utf8')).toBe('{"version":1,"libr');
  await page.waitForSelector('dialog [data-action="close"]:enabled');
  await page.click('dialog [data-action="close"]');
  expect(await page.isDisabled(`${LOCATION} [data-action="reset-library"]`)).toBe(true);
});

/** What makes `folder` an installation of osu! stable. */
async function makeOsu(folder: string): Promise<void> {
  await mkdir(path.join(folder, 'Songs'), { recursive: true });
  await writeFile(path.join(folder, 'osu!.db'), 'x');
}

it('says that the library is inside an osu! folder until it is moved out', async () => {
  const osuIn = (tempDir: string) => path.join(tempDir, 'games', 'osu!');
  const { page, tempDir } = await launchWith(async (dir) => {
    await makeOsu(osuIn(dir));
    await mkdir(path.join(osuIn(dir), 'Mine', 'songs'), { recursive: true });
    return JSON.stringify({ version: 1, libraryDir: path.join(osuIn(dir), 'Mine') });
  });
  const mine = path.join(osuIn(tempDir), 'Mine');
  await page.waitForSelector(`${NOTICE} [data-library-problem="insideOsu"]`);
  expect(await page.textContent(`${NOTICE} [data-field="problem-path"]`)).toBe(mine);
  expect(await page.textContent('[data-field="dataDir"]')).toBe(mine);
  await saveShot(page, 'library-problem-inside-osu');

  const outside = path.join(tempDir, 'moved');
  await answerImportDialog(launched!.app, [outside]);
  await page.click(`${NOTICE} [data-action="move-library"]`);
  await page.click('dialog [data-action="change"]:enabled');
  await page.click('dialog [data-action="move"]:enabled');
  await page.waitForFunction(
    (folder) => document.querySelector('[data-field="dataDir"]')?.textContent === folder,
    outside,
  );
  expect(await page.locator(`${NOTICE} > *`).count()).toBe(0);
  expect((await readdir(osuIn(tempDir))).sort()).toEqual(['Songs', 'osu!.db']);
});

it('does not open a library that would write among the files of osu!', async () => {
  const placeIn = (tempDir: string) => path.join(tempDir, 'mine', 'songs');
  const { page, tempDir } = await launchWith(async (dir) => {
    const osu = path.join(dir, 'games', 'osu!');
    await makeOsu(osu);
    await mkdir(path.join(dir, 'mine'));
    await symlink(path.join(osu, 'Songs'), placeIn(dir), 'junction');
    return JSON.stringify({ version: 1, libraryDir: path.join(dir, 'mine') });
  });
  await page.waitForSelector(`${NOTICE} [data-library-problem="osuData"]`);
  expect(await page.textContent(`${NOTICE} [data-field="problem-path"]`)).toBe(placeIn(tempDir));
  await saveShot(page, 'library-problem-osu-data');
  await page.click(`${NOTICE} [data-action="retry-library"]`);
  await page.waitForSelector('.toast--error:has-text("still leads into osu!")');
  expect(await readdir(path.join(tempDir, 'mine'))).toEqual(['songs']);
});

it('saves nothing in a library that turns out to write into osu! while it is open', async () => {
  const { page, tempDir } = await launchWith(async (dir) => {
    const mine = path.join(dir, 'mine');
    await mkdir(mine);
    await mkdir(path.join(dir, 'disk', 'Songs'), { recursive: true });
    await symlink(path.join(dir, 'disk', 'Songs'), path.join(mine, 'songs'), 'junction');
    return JSON.stringify({ version: 1, libraryDir: mine });
  }, 'osu!');
  const mine = path.join(tempDir, 'mine');
  const picked = await makeFakeLibrary(path.join(tempDir, 'picked'), 1);
  await page.waitForSelector(`[data-field="dataDir"]:has-text("${path.basename(mine)}")`);
  expect(await page.locator(`${NOTICE} > *`).count()).toBe(0);

  // osu! is installed, with its Songs on the other disk.
  await mkdir(path.join(tempDir, 'osu!'));
  await writeFile(path.join(tempDir, 'osu!', 'osu!.db'), 'x');
  const songs = path.join(tempDir, 'disk', 'Songs');
  await symlink(songs, path.join(tempDir, 'osu!', 'Songs'), 'junction');
  await page.evaluate(() => window.ord!.invoke('sources.rescan', { sources: ['stable'] }));
  await page.waitForSelector(`${NOTICE} [data-library-problem="writesOsu"]`);
  expect(await page.textContent(`${NOTICE} [data-field="problem-path"]`)).toBe(
    path.join(mine, 'songs'),
  );
  const refused = await importFiles(page, [picked.sets[0]!.archive]);
  expect(refused).toMatchObject({ ok: true, value: [{ ok: false }] });
  expect(await readdir(songs)).toEqual([]);
  await saveShot(page, 'library-problem-writes-osu');

  await page.click(`${NOTICE} [data-action="retry-library"]`);
  await page.waitForSelector(`${NOTICE} [data-library-problem="osuData"]`);
});
