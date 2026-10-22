// End-to-end check that coming back from a playback leaves the library where
// the user was: the same difficulty selected, the list scrolled as before.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

/** Enough sets that the list scrolls well beyond the window. */
const SET_COUNT = 40;

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
});

afterAll(async () => {
  await launched?.close();
});

/** The list's scroll position, and the selected set with where it shows. */
function listState(): Promise<{
  scrollTop: number;
  selected: string | null;
  visible: boolean;
}> {
  return page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('#beatmap-sets')!;
    const item = list.querySelector<HTMLElement>('[data-set-id][aria-selected="true"]');
    const box = list.getBoundingClientRect();
    const rect = item?.getBoundingClientRect();
    return {
      scrollTop: list.scrollTop,
      selected: item?.dataset.setId ?? null,
      visible: rect !== undefined && rect.top >= box.top && rect.bottom <= box.bottom,
    };
  });
}

describe('the library after a playback', () => {
  it('lists many imported sets', async () => {
    const audio = clickTrackWav(2000);
    const archives: string[] = [];
    for (let k = 0; k < SET_COUNT; k++) {
      const archive = path.join(
        launched.tempDir,
        'picked',
        `Set ${String(k).padStart(2, '0')}.osz`,
      );
      await mkdir(path.dirname(archive), { recursive: true });
      await writeFile(
        archive,
        makeZip([
          { name: `Set ${k} [Auto Test].osu`, data: syntheticOsuFile('click.wav') },
          { name: 'click.wav', data: audio, deflate: true },
        ]),
      );
      archives.push(archive);
    }
    await answerImportDialog(launched.app, archives);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT}"]`, { timeout: 60_000 });
  });

  it('keeps the selected set and the scroll position', async () => {
    // Scrolled about halfway, a set in view selected.
    await page.evaluate(() => {
      const list = document.querySelector<HTMLElement>('#beatmap-sets')!;
      list.scrollTop = (list.scrollHeight - list.clientHeight) / 2;
    });
    const target = await page.evaluate(async () => {
      // The list renders the items in view on the next frame.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const list = document.querySelector<HTMLElement>('#beatmap-sets')!;
      const box = list.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      const items = [...list.querySelectorAll<HTMLElement>('[data-set-id]')];
      const item = items.find((candidate) => candidate.getBoundingClientRect().top >= middle)!;
      return item.dataset.setId!;
    });
    await page.click(`#beatmap-sets [data-set-id="${target}"]`);
    const before = await listState();
    expect(before.selected).toBe(target);
    expect(before.scrollTop).toBeGreaterThan(100);

    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT}"]`);
    await page.waitForFunction(
      () => document.querySelector('#beatmap-sets [data-set-id][aria-selected="true"]') !== null,
    );

    const after = await listState();
    expect(after.selected).toBe(target);
    expect(Math.abs(after.scrollTop - before.scrollTop)).toBeLessThanOrEqual(1);
    expect(after.visible).toBe(true);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
