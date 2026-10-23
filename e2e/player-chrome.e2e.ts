// End-to-end check of the player's top bar and window: Auto's mods and speed
// (chosen in the library's Auto tab) play every object a 300 and show in the
// top bar; the skin menu reloads the playback with another skin where it was,
// and the next playback starts with it, as does ignoring the beatmap's colours
// in the settings; F turns
// fullscreen on and Esc leaves it without leaving the player.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import {
  SYNTHETIC_MAX_COMBO,
  SYNTHETIC_OBJECT_COUNT,
  clickTrackWav,
  syntheticOsuFile,
} from './synthetic-map.ts';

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
    expect(await page.textContent('[data-player="auto-mods"]')).toBe('+HRDT 1.25×');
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

  it('reloads the playback with the skin chosen, where it was, and remembers it', async () => {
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
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'player-skin-menu.png') });
    const chosen = await page.textContent('[data-select="player-skin"] .val');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    // The next playback starts with the skin chosen.
    await playAuto();
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent === name,
      chosen,
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });

  it("loads the playback again where it was when the beatmap's colours are ignored", async () => {
    await playAuto();
    const before = await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    await clickTimeline(page, 2500, before.range);
    await waitForPlayback(page, (state) => Math.abs(state.time - 2500) < 60);
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click('#player-settings-button');
    await page.click('[data-category="playback"]');
    await page.click(
      '[data-setting="ignore-beatmap-colours"] [data-switch="ignoreBeatmapColours"]',
    );
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
      timeout: 60_000,
    });
    const after = await waitForPlayback(page, (state) => Math.abs(state.time - 2500) < 60);
    expect(after.playing).toBe(false);
    // Changing it back loads it again too.
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.click('#player-settings-button');
    await page.click('[data-category="playback"]');
    await page.click(
      '[data-setting="ignore-beatmap-colours"] [data-switch="ignoreBeatmapColours"]',
    );
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
      timeout: 60_000,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });

  it('turns fullscreen on with F, and Esc leaves it before the player', async () => {
    await playAuto();
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyF');
    await page.waitForFunction(() => document.fullscreenElement !== null);
    // The button follows `fullscreenchange`, which fires at the next frame after
    // `document.fullscreenElement` changes: it is waited for, not read at once.
    const pressed = () => page.getAttribute('[data-player="fullscreen"]', 'aria-pressed');
    await expect.poll(pressed).toBe('true');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.fullscreenElement === null);
    await expect.poll(pressed).toBe('false');
    expect(await page.$('.playback')).not.toBeNull();
    // The button does the same; leaving the player leaves fullscreen.
    await page.click('[data-player="fullscreen"]');
    await page.waitForFunction(() => document.fullscreenElement !== null);
    await page.click('.playback-top .btn--ghost');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.waitForFunction(() => document.fullscreenElement === null);
  });

  it("keeps F11 and the player's fullscreen in step", async () => {
    /** The window's full screen, the page's, and the player's button. */
    const state = async () => ({
      window: await launched.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.isFullScreen(),
      ),
      page: await page.evaluate(() => document.fullscreenElement !== null),
      button: await page.getAttribute('[data-player="fullscreen"]', 'aria-pressed'),
    });
    const settles = (expected: { window: boolean; page: boolean; button: string }) =>
      expect.poll(state, { timeout: 5000 }).toEqual(expected);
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
    await settles({ window: false, page: false, button: 'false' });
    // F11 while the player is full screen leaves both.
    await page.keyboard.press('KeyF');
    await settles({ window: true, page: true, button: 'true' });
    await f11();
    await settles({ window: false, page: false, button: 'false' });
    // F inside F11's full screen, and out of it again, keeps the window full screen.
    await f11();
    await settles({ window: true, page: false, button: 'false' });
    await page.keyboard.press('KeyF');
    await settles({ window: true, page: true, button: 'true' });
    await page.keyboard.press('KeyF');
    await settles({ window: true, page: false, button: 'false' });
    // F11 in the player's full screen inside F11's leaves everything.
    await page.keyboard.press('KeyF');
    await settles({ window: true, page: true, button: 'true' });
    await f11();
    await settles({ window: false, page: false, button: 'false' });
    // Esc leaves the player's full screen, then the player.
    await page.keyboard.press('KeyF');
    await settles({ window: true, page: true, button: 'true' });
    await page.keyboard.press('Escape');
    await settles({ window: false, page: false, button: 'false' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });
});
