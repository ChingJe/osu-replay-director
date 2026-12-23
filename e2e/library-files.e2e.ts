// End-to-end checks of the library's file operations through the library screen: deleting an
// imported beatmap set (its replays stay) and a replay, and moving the library folder to
// another folder (a folder of its own inside the one picked, which holds other things) and
// back, after which the lists are the same as before. The library starts in
// its default folder (no ORD_DATA_DIR, which would fix it), under the test's temporary folder;
// deleted items go to a folder of the test instead of the system's trash.
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeFakeLibrary } from './fake-library.ts';
import type { FakeLibrary } from './fake-library.ts';
import { answerImportDialog, importFiles, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';

const SET_COUNT = 4;

let launched: LaunchedApp;
let page: Page;
let library: FakeLibrary;
/** The default library folder, under the test's folder. */
let defaultDir: string;

const LOCATION_DIALOG = 'dialog[data-dialog="library-location"]';

/** What the library lists, without the values computed in the background. */
function lists(): Promise<{ sets: unknown[]; skins: unknown[]; replays: unknown[] }> {
  return page.evaluate(async () => {
    const value = async <T>(result: Promise<{ ok: boolean; value?: T }>) => {
      const answer = await result;
      if (!answer.ok) throw new Error('A list could not be read.');
      return answer.value!;
    };
    const ord = window.ord!;
    const sets = await value(ord.invoke('library.listBeatmapSets', {}));
    const skins = await value(ord.invoke('library.listSkins', {}));
    const replays = await value(ord.invoke('library.listReplays', {}));
    return {
      sets: sets.map((set) => ({
        ...set,
        difficulties: set.difficulties.map(({ starRating: _stars, ...rest }) => rest),
      })),
      skins,
      replays: replays.map(({ starRating: _stars, pp: _pp, ...rest }) => rest),
    };
  });
}

/**
 * Chooses `item` of the menu `button` opens. The lists are drawn anew whenever values computed
 * in the background arrive; the menu must stay open through that, so `container`, which holds
 * the button, is redrawn (the library announced as changed) while the menu is open.
 */
async function chooseFromMenu(container: string, button: string, item: string): Promise<void> {
  await page.click(`${container} ${button}`);
  await page.$eval(container, (node) => {
    for (const child of node.children) child.setAttribute('data-stale', '');
  });
  await launched.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]!.webContents.mainFrame.send('ord:event', 'library.changed', {
      kinds: ['songs', 'replays'],
    });
  });
  await page.waitForFunction(
    (selector) =>
      [...(document.querySelector(selector)?.children ?? [])].some(
        (child) => !child.hasAttribute('data-stale'),
      ),
    container,
  );
  expect(await page.isVisible(`.menu [data-item="${item}"]`)).toBe(true);
  await page.click(`.menu [data-item="${item}"]`);
}

const LOCATION_ROW = '[data-setting="library-location"]';

/** Opens the settings' Library category and waits for the library's location. */
async function openLibrarySettings(): Promise<void> {
  await page.click('#settings-button');
  await page.click('[data-category="library"]');
  await page.waitForSelector(`${LOCATION_ROW} [data-field="library-facts"]`);
}

beforeAll(async () => {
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
  const paths = [...library.sets.map((set) => set.archive), ...library.replays];
  const result = await importFiles(page, paths);
  expect(result.ok).toBe(true);
  await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT}"]`, { timeout: 60_000 });
});

afterAll(async () => {
  await launched?.close();
});

describe('the library’s files', () => {
  it('deletes an imported set to the trash, keeping its replays', async () => {
    // The fake library's first set has two replays.
    const target = library.sets[0]!.title;
    const replaysBefore = (await lists()).replays.length;
    await page.fill('#library-search', target);
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.click('#beatmap-sets [data-set-id]');
    await chooseFromMenu('#detail .detail__scroll', '[data-action="set-menu"]', 'delete');
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="confirm"]');
    await page.waitForSelector('#beatmap-sets[data-count="0"]');
    await page.fill('#library-search', '');
    await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT - 1}"]`);
    const after = await lists();
    expect(after.sets).toHaveLength(SET_COUNT - 1);
    expect(after.replays).toHaveLength(replaysBefore);
    const trash = await readdir(path.join(launched.tempDir, 'trash'));
    expect(trash).toHaveLength(1);
    expect(await readdir(path.join(defaultDir, 'songs'))).toHaveLength(SET_COUNT - 1);
  });

  it('deletes a replay from the replays tab', async () => {
    const before = (await lists()).replays as { id: string }[];
    await page.click('[data-tab="replays"]');
    await page.waitForSelector(`#replay-table[data-count="${before.length}"]`);
    await page.click(`#replay-table [data-replay="${before[0]!.id}"]`);
    await chooseFromMenu('#replay-panel', '[data-action="replay-menu"]', 'delete');
    await page.waitForSelector('dialog[data-dialog="confirm-delete"][open]');
    expect(await page.textContent('dialog[data-dialog="confirm-delete"]')).toContain(
      'Delete this replay?',
    );
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="confirm"]');
    await page.waitForSelector(`#replay-table[data-count="${before.length - 1}"]`);
    const after = (await lists()).replays as { id: string }[];
    expect(after.map((replay) => replay.id)).toEqual(before.slice(1).map((replay) => replay.id));
    expect(await readdir(path.join(launched.tempDir, 'trash'))).toHaveLength(2);
    await page.click('[data-tab="beatmaps"]');
  });

  it('moves the library to another folder, listing the same afterwards', async () => {
    const before = await lists();
    // A folder that holds something already: the library goes into a folder of its own in it.
    const picked = path.join(launched.tempDir, 'moved');
    await mkdir(picked, { recursive: true });
    await writeFile(path.join(picked, 'notes.txt'), 'not the library');
    const target = path.join(picked, 'osu-replay-director');
    await writeFile(path.join(defaultDir, 'mine.txt'), 'not the app’s');
    await openLibrarySettings();
    expect(await page.textContent(`${LOCATION_ROW} [data-field="path"]`)).toBe(defaultDir);
    // Change… picks the folder, then the move dialog checks it and shows where it will go.
    await answerImportDialog(launched.app, [picked]);
    await page.click(`${LOCATION_ROW} [data-action="change-library"]`);
    await page.waitForSelector(`${LOCATION_DIALOG}[open] .move-check__ok`);
    expect(await page.textContent(`${LOCATION_DIALOG} [data-field="target"]`)).toBe(target);
    expect(await page.isVisible(`${LOCATION_DIALOG} [data-field="inside"]`)).toBe(true);
    const labels = await page.$$eval(`${LOCATION_DIALOG} .folder-row b`, (all) =>
      all.map((label) => [label.textContent, label.scrollWidth <= label.clientWidth]),
    );
    expect(labels).toEqual([
      ['Library folder', true],
      ['Move to', true],
    ]);
    await saveShot(page, 'library-location-inside');
    await page.click(`${LOCATION_DIALOG} [data-action="move"]`);
    await page.waitForFunction(
      ({ selector, folder }) =>
        document.querySelector(`${selector} [data-field="path"]`)?.textContent === folder,
      { selector: LOCATION_DIALOG, folder: target },
      { timeout: 60_000 },
    );
    await saveShot(page, 'library-location-moved');
    await page.locator('.toast', { hasText: target }).first().waitFor({ timeout: 10_000 });
    expect(await lists()).toEqual(before);
    // What is not the app's stays, and the user is told of it.
    expect(await readdir(defaultDir)).toEqual(['mine.txt']);
    const left = page.locator('.toast', { hasText: 'mine.txt' });
    await left.waitFor({ timeout: 10_000 });
    await saveShot(page, 'library-location-left');
    expect(await left.textContent()).toContain(defaultDir);
    expect(await left.locator('[data-toast-action="open folder"]').isVisible()).toBe(true);
    expect((await readdir(path.join(target, 'songs'))).length).toBe(SET_COUNT - 1);
    const info = await page.evaluate(() => window.ord!.invoke('app.info', {}));
    expect(info.ok && info.value.dataDir).toBe(target);
    // Its files are served from the new folder.
    const served = await page.evaluate(async () => {
      const sets = await window.ord!.invoke('library.listBeatmapSets', {});
      if (!sets.ok) return false;
      const set = sets.value[0]!;
      const url = `ord://imported/songs/${encodeURIComponent(set.id.slice('imported:'.length))}/${encodeURIComponent(set.difficulties[0]!.filename)}`;
      return (await fetch(url)).ok;
    });
    expect(served).toBe(true);

    // And back to the default folder, beside what stayed there.
    await page.click(`${LOCATION_DIALOG} [data-action="reset"]`);
    await page.waitForFunction(
      ({ selector, folder }) =>
        document.querySelector(`${selector} [data-field="path"]`)?.textContent === folder,
      { selector: LOCATION_DIALOG, folder: defaultDir },
      { timeout: 60_000 },
    );
    expect(await lists()).toEqual(before);
    expect(existsSync(target)).toBe(false);
    expect(await readdir(picked)).toEqual(['notes.txt']);
    expect(await readFile(path.join(defaultDir, 'mine.txt'), 'utf8')).toBe('not the app’s');
    await page.click(`${LOCATION_DIALOG} [data-action="close"]`);
    await page.waitForSelector(LOCATION_DIALOG, { state: 'detached' });
    // The settings' row follows the moves.
    await page.waitForFunction(
      ({ selector, folder }) =>
        document.querySelector(`${selector} [data-field="path"]`)?.textContent === folder,
      { selector: LOCATION_ROW, folder: defaultDir },
    );
    expect(await page.isDisabled(`${LOCATION_ROW} [data-action="reset-library"]`)).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT - 1}"]`);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
