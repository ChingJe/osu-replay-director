// End-to-end check of leaving the studio right after files were dropped on it: pictures made at
// test time (no real media, so it runs everywhere) are dropped on the monitor, and the studio is
// left to the library at once, before the import has finished placing them. Nothing may fail
// (no console error, no error notice), no placeholder may be left behind, and every picture the
// project holds must be one the library holds too, so no clip is half placed.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { centreOf, dragOver, letGo, pickUpFiles } from './drop-files.ts';
import { invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { PANEL } from './media-panel.ts';
import { savedProject } from './saved.ts';
import { openAutoStudio } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;
let wide: string;
let tall: string;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  const dir = path.join(launched.tempDir, 'pictures');
  await mkdir(dir, { recursive: true });
  wide = path.join(dir, 'wide.png');
  tall = path.join(dir, 'tall.png');
  await writeFile(wide, solidPng(64, 32, [200, 60, 60, 255]));
  await writeFile(tall, solidPng(32, 64, [60, 60, 200, 255]));
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

/** Drops the files at `paths` on the monitor's centre. */
async function dropOnMonitor(paths: string[]): Promise<void> {
  const point = await centreOf(page, '[data-studio="monitor"]');
  await pickUpFiles(page, paths);
  await dragOver(page, point);
  await letGo(page, point);
}

const BACK = '[data-tip="Back to the library"]';

/** From the library after the studio was left: waits, checks nothing failed, opens the studio again. */
async function comeBack(imported: string[]): Promise<void> {
  await page.waitForSelector('.library-top');
  // The imports that were under way finish in the library, whatever the studio did.
  await untilValue(
    async () => (await invoke(page, 'assets.list', {})).map((entry) => entry.name),
    (names) => imported.every((name) => names.includes(name)),
    { timeoutMs: 30_000 },
  );
  expect(await page.locator('.toast--error').count()).toBe(0);
  expect(launched.consoleErrors).toEqual([]);
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  if ((await page.locator('.playback[data-studio]').count()) === 0)
    await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });
  expect(await page.locator('.tl-pending, [data-studio="pending"] [data-pending]').count()).toBe(0);
  await page.click('[data-tab="media"]');
}

/** Every picture that the open project's element clips use is one of the library's files. */
async function expectNoHalfPlacedClip(): Promise<void> {
  const library = new Set((await invoke(page, 'assets.list', {})).map((entry) => entry.sha256));
  const clips = (await savedProject(page)).project.timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is ElementClip => clip.kind === 'element' && clip.options.file != null);
  for (const clip of clips) expect(library.has(clip.options.file as string)).toBe(true);
}

describe('leaving the studio right after files were dropped', () => {
  it('leaves cleanly after one picture was dropped on the monitor', async () => {
    await dropOnMonitor([wide]);
    await page.click(BACK);
    await comeBack(['wide.png']);
    await expectNoHalfPlacedClip();
  }, 120_000);

  it('imports but does not place pictures whose import was confirmed as the studio was left', async () => {
    await dropOnMonitor([wide, tall]);
    await page.waitForSelector(PANEL);
    // Confirmed and left in the same turn: the pictures arrive after the studio is gone.
    await page.evaluate(
      ([confirm, back]) => {
        document.querySelector<HTMLElement>(confirm!)!.click();
        document.querySelector<HTMLElement>(back!)!.click();
      },
      [`${PANEL} [data-action="confirm"]:not([disabled])`, BACK],
    );
    await comeBack(['wide.png', 'tall.png']);
    await expectNoHalfPlacedClip();
    // The picture is in the library, and the project the studio opens again does not use it.
    const sha = (await invoke(page, 'assets.list', {})).find(
      (entry) => entry.name === 'tall.png',
    )?.sha256;
    expect(sha, 'the picture reached the library').toBeDefined();
    const clips = (await savedProject(page)).project.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'element' && clip.options.file === sha);
    expect(clips).toEqual([]);
  }, 120_000);

  it('left no error behind', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
