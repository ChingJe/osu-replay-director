// End-to-end check of the player's top bar and window: Auto's mods and speed
// (chosen in the library's Auto tab) play every object a 300 and show in the
// top bar; the skin menu writes the project's clips and reloads the playback with
// another skin where it was, and an export asked for meanwhile opens once it has
// loaded, while a default of the settings leaves the open playback alone; the
// fullscreen button and F11 share the window's fullscreen, and Esc never leaves it
// (it goes back to the library, fullscreen stays).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import {
  SYNTHETIC_MAX_COMBO,
  SYNTHETIC_OBJECT_COUNT,
  clickTrackWav,
  syntheticOsuFile,
} from './synthetic-map.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 500;

let launched: LaunchedApp;
let page: Page;

/** Plays the selected difficulty with Auto from the library. */
async function playAuto(): Promise<void> {
  await page.waitForSelector('#play-button');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      {
        name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
        data: syntheticOsuFile('click.wav'),
      },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
});

afterAll(async () => {
  await launched?.close();
});

describe("the player's top bar and window", () => {
  it('plays Auto with its mods and speed, every object a 300, and shows them', async () => {
    await page.click('[data-subtab="auto"]');
    await page.click('[data-auto-mod="HR"]');
    await page.click('[data-auto-mod="DT"]');
    // Dragging the slider: input while it moves, change when it is let go.
    await page.$eval('[data-field="auto-speed"]', (input) => {
      (input as HTMLInputElement).value = '1.25';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(await page.inputValue('[data-field="auto-speed"]')).toBe('1.25');
    await playAuto();
    expect(await page.textContent('[data-player="auto-mods"]')).toBe('+DTHR 1.25×');
    await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Digit6');
    const end = await waitForPlayback(
      page,
      (state) => !state.playing && state.time >= state.range.end,
    );
    expect(end.counts).toEqual({
      count300: SYNTHETIC_OBJECT_COUNT,
      count100: 0,
      count50: 0,
      countMiss: 0,
    });
    expect(end.maxCombo).toBe(SYNTHETIC_MAX_COMBO);
  });

  it('writes the skin chosen to the project and reloads the playback where it was', async () => {
    const before = await waitForPlayback(page, () => true);
    await clickTimeline(page, 2000, before.range);
    expect(await page.textContent('[data-select="player-skin"] .val')).toBe('Clean (built-in)');
    await page.click('[data-select="player-skin"] .select__btn');
    await page.click('[data-select="player-skin"] [role="option"][data-value="builtin:flat"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-select="player-skin"] .val')?.textContent !==
        'Clean (built-in)',
    );
    const after = await waitForPlayback(page, (state) => Math.abs(state.time - 2000) < 60);
    expect(after.playing).toBe(false);
    expect(after.speed).toBe(2);
    await saveShot(page, 'player-skin-menu');
    const chosen = await page.textContent('[data-select="player-skin"] .val');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    // The project is the replay's own: the next playback of it has the skin chosen.
    await playAuto();
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent === name,
      chosen,
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });

  it('opens the export dialog asked for while the playback loads again', async () => {
    await playAuto();
    const current = await page.textContent('[data-select="player-skin"] .val');
    await page.click('[data-select="player-skin"] .select__btn');
    const other = page
      .locator('[data-select="player-skin"] [role="option"][data-value^="builtin:"]')
      .filter({ hasNotText: current ?? '' })
      .first();
    // Pressed from the page as the load starts: a key sent from outside may come once it is done.
    const pressed = await page.evaluateHandle(() => ({
      state: new Promise<string | undefined>((resolve) => {
        const watch = new MutationObserver(() => {
          const playback = document.querySelector<HTMLElement>('.playback');
          if (playback?.dataset.state !== 'loading') return;
          watch.disconnect();
          const press = { code: 'KeyE', key: 'e', ctrlKey: true, bubbles: true };
          document.body.dispatchEvent(new KeyboardEvent('keydown', press));
          resolve(playback.dataset.state);
        });
        watch.observe(document.body, { subtree: true, childList: true, attributes: true });
      }),
    }));
    await other.click();
    expect(await pressed.evaluate((handle) => handle.state)).toBe('loading');
    await page.waitForSelector('dialog[data-dialog="export"][open]', { timeout: 60_000 });
    expect(await page.getAttribute('.playback', 'data-state')).toBe('ready');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });

  it('does not load the open playback again when a default of Settings changes', async () => {
    await playAuto();
    const before = await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    await clickTimeline(page, 2500, before.range);
    await waitForPlayback(page, (state) => Math.abs(state.time - 2500) < 60);
    // The project the playback draws has its own look; Settings only has what new projects start with.
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click('#player-settings-button');
    await page.click('[data-category="playback"]');
    await page.click(
      '[data-setting="ignore-beatmap-colours"] [data-switch="ignoreBeatmapColours"]',
    );
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
    // A playback loaded again would be a new element, without the mark; give it time to appear.
    await quietFor(QUIET_MS);
    expect(await page.locator('.playback[data-old][data-state="ready"]').count()).toBe(1);
    const after = await waitForPlayback(page, (state) => Math.abs(state.time - 2500) < 60);
    expect(after.playing).toBe(false);
    // Back as it was.
    await page.click('#player-settings-button');
    await page.click('[data-category="playback"]');
    await page.click(
      '[data-setting="ignore-beatmap-colours"] [data-switch="ignoreBeatmapColours"]',
    );
    await page.click('[data-settings="close"]');
    await quietFor(QUIET_MS);
    expect(await page.locator('.playback[data-old][data-state="ready"]').count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });

  it('shares the window fullscreen between F11 and the button; Esc never leaves it', async () => {
    /** The window's full screen, the page's own, and the player's button. */
    const state = async () => ({
      window: await launched.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.isFullScreen(),
      ),
      page: await page.evaluate(() => document.fullscreenElement !== null),
      button: await page.getAttribute('[data-player="fullscreen"]', 'aria-pressed'),
    });
    const settles = (expected: { window: boolean; button: string }) =>
      expect.poll(state).toEqual({ ...expected, page: false });
    // F11 is the window's key, handled before the page; a key event sent to the window's
    // contents goes through that handler (Playwright's keyboard does not).
    const f11 = () =>
      launched.app.evaluate(({ BrowserWindow }) => {
        const contents = BrowserWindow.getAllWindows()[0]!.webContents;
        contents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' });
        contents.sendInputEvent({ type: 'keyUp', keyCode: 'F11' });
      });
    await playAuto();
    await page.keyboard.press('Space');
    await settles({ window: false, button: 'false' });
    // F is no longer a fullscreen key.
    await page.keyboard.press('KeyF');
    await settles({ window: false, button: 'false' });
    // The button and F11 turn the same fullscreen on and off, and the button shows it.
    await page.click('[data-player="fullscreen"]');
    await settles({ window: true, button: 'true' });
    await f11();
    await settles({ window: false, button: 'false' });
    await f11();
    await settles({ window: true, button: 'true' });
    await page.click('[data-player="fullscreen"]');
    await settles({ window: false, button: 'false' });
    // Esc never leaves fullscreen: it does the player's own thing, going back to the library.
    const windowFullScreen = () =>
      launched.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.isFullScreen(),
      );
    await f11();
    await settles({ window: true, button: 'true' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await expect.poll(windowFullScreen).toBe(true);
    // Fullscreen is the window's: it stays on in the library, and a player opened in it shows it.
    await playAuto();
    await settles({ window: true, button: 'true' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await quietFor(QUIET_MS);
    expect(await windowFullScreen()).toBe(true);
    // Only F11 (or the button) leaves it.
    await f11();
    await expect.poll(windowFullScreen).toBe(false);
  });
});
