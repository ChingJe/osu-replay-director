// End-to-end check that the settings only give what a new project starts with, and that the player
// writes the project: a default skin chosen in Settings while a replay is open leaves its project
// alone (the next replay opened without a project starts with it), and the Auto cursor chosen in
// the player is written to the project as one step of its history, not to the settings.
import { playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { effectivePrefs, flushSaves, savedPrefs } from './saved.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { quietFor, untilValue } from './timing.ts';

const FIRST_SET = 'imported:Synthetic Artist - Synthetic Song';
const SECOND_SET = 'imported:Plain Artist - Plain Song';
const MENU = '[data-select="player-skin"]';
/** How long the page is watched for something that must not happen. */
const QUIET_MS = 500;

let launched: LaunchedApp;
let page: Page;

/** The project the open replay has now (what the page keeps, a draft without a file included). */
async function liveTimeline(): Promise<EditTimeline> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  return (live!.project as { timeline: EditTimeline }).timeline;
}

/** The skins of the playfield clips of the open replay's project. */
async function projectSkins(): Promise<string[]> {
  return playfieldClipsOf(await liveTimeline()).map((clip) => clip.look.skinId);
}

/** Plays the set `setId` with Auto from the library and waits for the player. */
async function openPlayer(setId: string): Promise<void> {
  await page.click(`#beatmap-sets [data-set-id="${setId}"]`);
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, () => true);
}

/** Goes back to the library (Esc). */
async function closePlayer(): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  const first = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(first), { recursive: true });
  await writeFile(
    first,
    makeZip([
      {
        name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
        data: syntheticOsuFile('click.wav'),
      },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  const second = path.join(launched.tempDir, 'picked', 'Plain Artist - Plain Song.osz');
  await writeFile(
    second,
    makeZip([
      {
        name: 'Plain Artist - Plain Song (Test Mapper) [Auto Test].osu',
        data: osuFile({
          general: {
            AudioFilename: 'click.wav',
            AudioLeadIn: 0,
            Mode: 0,
            StackLeniency: undefined,
          },
          metadata: {
            Title: 'Plain Song',
            Artist: 'Plain Artist',
            Creator: 'Test Mapper',
            Version: 'Auto Test',
          },
          difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
          events: [],
          timingPoints: ['0,500,4,1,0,70,1,0'],
          hitObjects: ['100,100,1000,5,0,0:0:0:0:', '220,140,1500,1,2,0:0:0:0:'],
        }),
      },
      { name: 'click.wav', data: clickTrackWav(4000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [first, second]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="2"]');
});

afterAll(async () => {
  await launched?.close();
});

describe('the default skin of the settings', () => {
  it('leaves the open project alone, and is what the next replay without a project starts with', async () => {
    await openPlayer(FIRST_SET);
    expect(await projectSkins()).toEqual(['builtin:clean']);
    // Watching a replay without changing anything leaves no project file.
    await flushSaves(page);
    expect(await invoke(page, 'projects.list', {})).toEqual([]);
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));

    await page.click('#player-settings-button');
    await page.click('[data-category="playback"]');
    await page.click('[data-setting="skin"] [data-select="skin"] .select__btn');
    await page.click('[data-setting="skin"] [role="option"][data-value="builtin:flat"]');
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
    expect((await effectivePrefs(page)).skinId).toBe('builtin:flat');

    // A playback loaded again would be a new element, without the mark; give it time to appear.
    await quietFor(QUIET_MS);
    // The playback on screen was not loaded again, and its project and menu are the same.
    expect(await page.locator('.playback[data-old][data-state="ready"]').count()).toBe(1);
    expect(await projectSkins()).toEqual(['builtin:clean']);
    expect(await page.textContent(`${MENU} .val`)).toBe('Clean (built-in)');
    await closePlayer();

    // Another replay, which has no project yet, starts with the settings' skin.
    await openPlayer(SECOND_SET);
    expect(await projectSkins()).toEqual(['builtin:flat']);
    expect(await page.textContent(`${MENU} .val`)).toBe('Flat (built-in)');
    await closePlayer();
  });
});

describe("Auto's cursor chosen in the player", () => {
  const style = async (): Promise<string | undefined> => {
    const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
    return (live!.project as { auto: { cursor: { style: string } } | null }).auto?.cursor.style;
  };
  const settingsCursor = async (): Promise<string | undefined> =>
    ((await savedPrefs(page)).auto as { cursor?: { style?: string } } | undefined)?.cursor?.style;

  it('is written to the project as one step, and the settings keep their cursor', async () => {
    await openPlayer(FIRST_SET);
    const before = await style();
    expect(before).toBe('natural');
    const settingsBefore = await settingsCursor();

    await page.click('[data-select="player-cursor"] .select__btn');
    await page.click('[data-select="player-cursor"] [role="option"][data-value="lazer"]');
    await untilValue(style, (now) => now === 'lazer');
    expect(await settingsCursor()).toBe(settingsBefore);

    // One step of the history: the studio's undo gives the cursor back.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+KeyZ');
    await untilValue(style, (now) => now === 'natural');
    expect(await settingsCursor()).toBe(settingsBefore);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await closePlayer();
  });
});

describe('a skin that cannot be loaded', () => {
  /** Makes the library skins `ids` fail to load (the test build's hook), or none. */
  const failing = (ids: string[]) =>
    page.evaluate((list) => {
      window.__ordTestFailSkins = list;
    }, ids);
  const warnings = () => page.locator('.toast .msg', { hasText: 'could not be loaded' }).count();
  const shown = () => page.textContent(`${MENU} .val`);

  it('is drawn in the default skin with one warning, the project keeps it, and another choice loads again', async () => {
    await openPlayer(FIRST_SET);
    // The settings' default skin is Flat now (an earlier test): the project is given Clean.
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click(`${MENU} .select__btn`);
    await page.click(`${MENU} [role="option"][data-value="builtin:clean"]`);
    await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
      timeout: 60_000,
    });
    expect(await projectSkins()).toEqual(['builtin:clean']);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await failing(['builtin:flat']);
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click(`${MENU} .select__btn`);
    await page.click(`${MENU} [role="option"][data-value="builtin:flat"]`);
    await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
      timeout: 60_000,
    });
    // The screen is there with its menu, naming the project's skin; the project was not changed
    // by the fallback (the one step is the choice itself).
    expect(await shown()).toBe('Flat (built-in)');
    expect(await projectSkins()).toEqual(['builtin:flat']);
    await page.waitForSelector('.toast .msg:has-text("could not be loaded")');
    expect(await warnings()).toBe(1);
    await quietFor(QUIET_MS);
    expect(await warnings()).toBe(1);

    // Another choice loads again with that skin, which is drawn now.
    await failing([]);
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click(`${MENU} .select__btn`);
    await page.click(`${MENU} [role="option"][data-value="builtin:neon"]`);
    await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
      timeout: 60_000,
    });
    expect(await shown()).toBe('Neon (built-in)');
    expect(await projectSkins()).toEqual(['builtin:neon']);
    await closePlayer();
  });

  it('leaves the Skin menu on the error screen, and a skin chosen there loads the screen again', async () => {
    await openPlayer(FIRST_SET);
    // Neither the project's skin nor the default one can be loaded: the screen cannot be made.
    await failing(['builtin:clean', 'builtin:neon', 'builtin:flat']);
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click(`${MENU} .select__btn`);
    await page.click(`${MENU} [role="option"][data-value="builtin:flat"]`);
    await page.waitForSelector('.playback:not([data-old])[data-state="error"]', {
      timeout: 60_000,
    });
    expect(await page.isVisible(MENU)).toBe(true);
    expect(await page.isDisabled(`${MENU} .select__btn`)).toBe(false);
    expect(await shown()).toBe('Flat (built-in)');

    await failing([]);
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click(`${MENU} .select__btn`);
    await page.click(`${MENU} [role="option"][data-value="builtin:clean"]`);
    await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
      timeout: 60_000,
    });
    expect(await shown()).toBe('Clean (built-in)');
    expect(await projectSkins()).toEqual(['builtin:clean']);
    await closePlayer();
  });
});
