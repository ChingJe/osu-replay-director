import { mkdir, readFile, readdir, realpath, rename, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { PROJECT_FORMAT } from '@ord/core';
import { afterEach, expect, it } from 'vitest';
import { moveFolder } from '../test-support/move-folder.ts';
import { makeFakeLibrary } from './fake-library.ts';
import { answerImportDialog, importFiles, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { answerLinkQuestion, holdLinkQuestion, linkQuestion } from './link-question.ts';
import { closeSettings, openSettings } from './settings-start-rows.ts';
import { saveShot } from './shots.ts';

const NOTICE = '[data-notice="library"]';
const LOCATION = '[data-setting="library-location"]';

let launched: LaunchedApp | undefined;

afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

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
    const linkedFolders = [await realpath(path.join(dir, 'disk', 'Songs'))];
    return JSON.stringify({ version: 1, libraryDir: mine, linkedFolders });
  }, 'osu!');
  const mine = path.join(tempDir, 'mine');
  const picked = await makeFakeLibrary(path.join(tempDir, 'picked'), 1);
  await page.waitForSelector(
    `[data-field="dataDir"]:has-text(${JSON.stringify(path.basename(mine))})`,
  );
  expect(await page.locator(`${NOTICE} > *`).count()).toBe(0);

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

it('asks about a link before it opens the library, and takes no input meanwhile', async () => {
  const { page, tempDir, settingsFile } = await launchWith(async (dir) => {
    const disk = path.join(dir, 'disk', 'Songs');
    await mkdir(disk, { recursive: true });
    await mkdir(path.join(dir, 'away'));
    await symlink(disk, path.join(dir, 'away', 'songs'), 'junction');
    return JSON.stringify({ version: 1, libraryDir: path.join(dir, 'mine') });
  });
  const { app } = launched!;
  const mine = path.join(tempDir, 'mine');
  const disk = await realpath(path.join(tempDir, 'disk', 'Songs'));
  await page.waitForSelector(`${NOTICE} [data-library-problem="missing"]`);
  await rename(path.join(tempDir, 'away'), mine);
  const retry = `${NOTICE} [data-action="retry-library"]`;
  const busy = 'dialog[data-dialog="busy"]';

  await holdLinkQuestion(app);
  await page.click(retry);
  const question = await linkQuestion(app);
  expect(question.message).toContain(`“songs” in your library leads to ${disk}.`);
  await page.waitForSelector(busy);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(await page.isVisible(busy)).toBe(true);
  await answerLinkQuestion(app, 1);
  await page.waitForSelector(busy, { state: 'detached' });
  await page.waitForSelector(`${NOTICE} [data-library-problem="unconfirmed"]`);
  expect(await page.isEnabled(retry)).toBe(true);
  expect(await page.locator('.toast--error').count()).toBe(0);
  expect(await readdir(disk)).toEqual([]);
  await saveShot(page, 'library-problem-unconfirmed');

  await holdLinkQuestion(app);
  await page.click(retry);
  await linkQuestion(app);
  await answerLinkQuestion(app, 0);
  await page.waitForFunction(
    (folder) => document.querySelector('[data-field="dataDir"]')?.textContent === folder,
    mine,
  );
  expect(await page.locator(`${NOTICE} > *`).count()).toBe(0);
  expect(JSON.parse(await readFile(settingsFile, 'utf8'))).toEqual({
    version: 1,
    libraryDir: mine,
    linkedFolders: [disk],
  });
});

it('asks to choose each osu! again after the file with them was damaged', async () => {
  const { page, tempDir } = await launchWith(async (dir) => {
    await writeFile(path.join(dir, 'user-data', 'local-sources.json'), '{"half');
    // A cache folder that ORD_CACHE_DIR names is only taken now when it was used before.
    await mkdir(path.join(dir, 'cache', 'local'), { recursive: true });
    return JSON.stringify({ version: 1 });
  });
  const row = (source: string) => `.settings [data-folder="${source}"]`;
  const mark = '[data-field="choose-again"]';
  await openSettings(page, 'folders');
  await page.waitForSelector(`${row('lazer')} ${mark}`);
  expect(await page.isVisible(`${row('stable')} [data-folder="songs"]`)).toBe(true);
  await page.click(`${row('stable')} [data-action="auto"]`);
  await page.waitForSelector(`${row('stable')} ${mark}`, { state: 'detached' });
  expect(await page.isVisible(`${row('lazer')} ${mark}`)).toBe(true);
  await saveShot(page, 'library-problem-choose-osu-again');
  const file = path.join(tempDir, 'user-data', 'local-sources.json');
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    stable: { mode: 'auto' },
    lazer: { mode: 'auto', chooseAgain: true },
  });
});

const PROJECT_ID = 'aaaaaaaaaaaa';
const PROJECT_META = {
  name: 'Kept',
  plays: [{ kind: 'replay', hash: 'a'.repeat(32) }],
  title: 'T',
  subtitle: 'S',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};
const PROJECT_FILE = `{"format":"${PROJECT_FORMAT}","version":2,"id":"${PROJECT_ID}","meta":${JSON.stringify(PROJECT_META)},"project":\n{}}\n`;

it('says that the drive with the projects is away, not that there are none, until it is back', async () => {
  const { page, tempDir } = await launchWith(async (dir) => {
    const mine = path.join(dir, 'mine');
    const disk = path.join(dir, 'disk', 'Projects');
    await mkdir(mine);
    await mkdir(disk, { recursive: true });
    await symlink(disk, path.join(mine, 'projects'), 'junction');
    const linkedFolders = [await realpath(disk)];
    await writeFile(path.join(disk, `${PROJECT_ID}.json`), PROJECT_FILE);
    await moveFolder(path.join(dir, 'disk'), path.join(dir, 'unplugged'));
    return JSON.stringify({ version: 1, libraryDir: mine, linkedFolders });
  });
  const link = path.join(tempDir, 'mine', 'projects');
  await page.waitForSelector(`${NOTICE} [data-library-problem="folderAway"]`);
  expect(await page.textContent(`${NOTICE} [data-field="problem-path"]`)).toBe(link);
  expect(await page.textContent(NOTICE)).toContain(path.join(tempDir, 'disk', 'Projects'));
  await page.click('button[data-tab="projects"]');
  await page.waitForSelector('#project-list:has-text("while the folder of your projects is away")');
  expect(await page.isVisible('.projects-col .list-head .project-pick')).toBe(false);
  await saveShot(page, 'library-problem-folder-away');

  const retry = `${NOTICE} [data-action="retry-library"]`;
  await page.click(retry);
  await page.waitForSelector('.toast--warning:has-text("not there")');
  expect(await page.isVisible('.toast--error')).toBe(false);
  expect(await page.isEnabled(retry)).toBe(true);

  await moveFolder(path.join(tempDir, 'unplugged'), path.join(tempDir, 'disk'));
  await page.click(retry);
  await page.waitForSelector(`${NOTICE} > *`, { state: 'detached' });
  await page.click('button[data-tab="projects"]');
  await page.waitForSelector(`[data-project="${PROJECT_ID}"]`);
});

it('goes on with the folder that is still away when another is back, and tells of one that goes', async () => {
  const { page, tempDir } = await launchWith(async (dir) => {
    const mine = path.join(dir, 'mine');
    await mkdir(mine);
    const linkedFolders: string[] = [];
    for (const name of ['projects', 'assets']) {
      const disk = path.join(dir, `disk of ${name}`);
      await mkdir(disk);
      await symlink(disk, path.join(mine, name), 'junction');
      linkedFolders.push(await realpath(disk));
      if (name === 'projects') await writeFile(path.join(disk, `${PROJECT_ID}.json`), PROJECT_FILE);
      await moveFolder(disk, `${disk}, unplugged`);
    }
    return JSON.stringify({ version: 1, libraryDir: mine, linkedFolders });
  });
  const disk = (name: string) => path.join(tempDir, `disk of ${name}`);
  const plugIn = (name: string) => moveFolder(`${disk(name)}, unplugged`, disk(name));
  const noticeOf = (name: string) =>
    `${NOTICE} [data-library-problem="folderAway"]:has-text(${JSON.stringify(path.join(tempDir, 'mine', name))})`;
  await page.click('button[data-tab="projects"]');
  await page.waitForSelector('#project-list:has-text("while the folder of your projects is away")');
  await page.waitForSelector(noticeOf('assets'));
  await page.waitForSelector(
    `#project-list:has-text(${JSON.stringify(path.join(tempDir, 'mine', 'projects'))})`,
  );
  expect(await page.locator('.toast--error').count()).toBe(0);

  await plugIn('projects');
  await page.click(`${NOTICE} [data-action="retry-library"]`);
  await page.waitForSelector(`[data-project="${PROJECT_ID}"]`);
  await page.waitForSelector(noticeOf('assets'));

  await openSettings(page, 'library');
  await page.click('[data-action="manage-media-library"]');
  const media = 'dialog[data-dialog="media-library"]';
  await page.waitForSelector(`${media} :text("cannot be read while their folder is away")`);
  await saveShot(page, 'library-problem-media-away');
  await page.click(`${media} [data-action="cancel"]`);
  await closeSettings(page);

  await plugIn('assets');
  await page.click(`${NOTICE} [data-action="retry-library"]`);
  await page.waitForSelector(`${NOTICE} > *`, { state: 'detached' });

  await moveFolder(disk('projects'), `${disk('projects')}, unplugged`);
  await page.click('button[data-tab="projects"]');
  await page.waitForSelector(noticeOf('projects'));
});
