// End-to-end checks of the library's file operations through the library screen: deleting an
// imported beatmap set (its replays stay) and a replay. The library starts in its default
// folder (no ORD_DATA_DIR), under the test's temporary folder; deleted items go to a folder of
// the test instead of the system's trash.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeFakeLibrary } from './fake-library.ts';
import type { FakeLibrary } from './fake-library.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

const SET_COUNT = 4;

let launched: LaunchedApp;
let page: Page;
let library: FakeLibrary;
/** The default library folder, under the test's folder. */
let defaultDir: string;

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
 * Chooses `item` of the menu `button` opens. The menu closes when its button is drawn anew
 * (the lists change while the background work of a fresh library goes on), so it is opened
 * again until the choice lands.
 */
async function chooseFromMenu(button: string, item: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    await page.click(button);
    try {
      await page.click(`.menu [data-item="${item}"]`, { timeout: 2_000 });
      return;
    } catch (error) {
      if (attempt >= 10) throw error;
    }
  }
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
  const result = await page.evaluate(
    (list) => window.ord!.invoke('library.import', { paths: list }),
    paths,
  );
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
    await chooseFromMenu('#detail [data-action="set-menu"]', 'delete');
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
    await chooseFromMenu('#replay-panel [data-action="replay-menu"]', 'delete');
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

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
