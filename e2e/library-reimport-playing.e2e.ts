// End-to-end check of importing again the beatmap set that is being played: the import replaces
// the set (the same files come back), the playback goes on, and the library lists the same set.
// On Windows, where a file another program holds open cannot be replaced, the import of a set
// with a file held open is refused as in use, the set stays as it was and complete, and the same
// import works once the file is let go.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { ImportResult } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOLDS_LOCK, NO_LOCK_REASON, holdFileOpen } from '../test-support/file-hold.ts';
import { makeFakeLibrary } from './fake-library.ts';
import type { FakeLibrary } from './fake-library.ts';
import { importFiles, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';

let launched: LaunchedApp;
let page: Page;
let library: FakeLibrary;
/** The folder of the imported set that is played, in the library. */
let setFolder = '';

/** The files of `folder` with a hash of each one's bytes, by name. */
async function contents(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const name of (await readdir(folder)).sort()) {
    found[name] = createHash('sha256')
      .update(await readFile(path.join(folder, name)))
      .digest('hex');
  }
  return found;
}

/** Imports the played set's archive again and answers what the import said of it. */
async function importAgain(): Promise<ImportResult> {
  const result = await importFiles(page, [library.sets[0]!.archive]);
  if (!result.ok) throw new Error(`The import failed: ${result.error.message}`);
  return result.value[0]!;
}

beforeAll(async () => {
  launched = await launchApp(async ({ tempDir }) => {
    library = await makeFakeLibrary(path.join(tempDir, 'picked'), 2);
  });
  page = launched.page;
  await page.setViewportSize({ width: 1440, height: 900 });
  const imported = await importFiles(
    page,
    library.sets.map((set) => set.archive),
  );
  expect(imported.ok).toBe(true);
  await page.waitForSelector('#beatmap-sets[data-count="2"]', { timeout: 60_000 });
  // Auto plays the first set's first difficulty.
  await page.fill('#library-search', library.sets[0]!.title);
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#beatmap-sets [data-set-id]');
  await page.click('[data-difficulty]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (state) => state.playing);
  const sets = await page.evaluate(() => window.ord!.invoke('library.listBeatmapSets', {}));
  if (!sets.ok) throw new Error('The sets could not be listed');
  const played = sets.value.find((set) => set.title === library.sets[0]!.title)!;
  const info = await page.evaluate(() => window.ord!.invoke('app.info', {}));
  if (!info.ok) throw new Error('No app info');
  setFolder = path.join(info.value.dataDir, 'songs', played.id.slice('imported:'.length));
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describe('importing again the set that is being played', () => {
  it('replaces the set with the same files and the playback goes on', async () => {
    const before = await contents(setFolder);
    expect(Object.keys(before).length).toBeGreaterThan(1);
    const played = (await waitForPlayback(page, (state) => state.playing)).time;
    const result = await importAgain();
    expect(result).toMatchObject({ ok: true, type: 'beatmapset' });
    expect(await contents(setFolder)).toEqual(before);
    // Still playing the same map: the time moves on.
    await waitForPlayback(page, (state) => state.playing && state.time > played);
  });

  describe.skipIf(!HOLDS_LOCK)(`with a file of the set held open (${NO_LOCK_REASON})`, () => {
    it('is refused as in use, leaves the set whole, and works once the file is let go', async () => {
      const before = await contents(setFolder);
      const file = path.join(setFolder, Object.keys(before)[0]!);
      const hold = await holdFileOpen(file);
      try {
        const refused = await importAgain();
        // The code and message are compared as one text, so that a failure shows what the app said.
        expect(refused.ok ? 'imported' : `${refused.error.code}: ${refused.error.message}`).toMatch(
          /^IN_USE: /,
        );
        expect(await contents(setFolder)).toEqual(before);
        const sets = await page.evaluate(() => window.ord!.invoke('library.listBeatmapSets', {}));
        expect(sets.ok && sets.value.length).toBe(2);
      } finally {
        await hold.release();
      }
      const result = await until(importAgain, (answer) => answer.ok, {
        timeoutMs: 20_000,
        intervalMs: 500,
      });
      expect(result.ok).toBe(true);
      expect(await contents(setFolder)).toEqual(before);
    });
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
