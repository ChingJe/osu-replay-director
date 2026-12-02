// End-to-end check that the setting "Preview frame rate" changes the rate the studio's preview and
// the player draw at: through the settings screen, as a user changes it, with the display pinned
// at 144 Hz (the test hook that stands in for the monitor) and the export at 30 fps for the last
// choice. The studio reports the rate it was made at; the player is read by how many of the
// display's animation frames it drew a picture for. How the rate is decided from the choice, the
// display and the export is checked by unit tests, and that the studio's preview is exact at
// its rate by the preview comparisons; this checks that the setting reaches both.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openPlay, launchWithLongMap } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { waitForPreview } from './preview-rig.ts';
import { waitForPlayback } from './player.ts';

let app: PreviewApp;
let page: Page;

/** The display the test hook says the window is on, Hz. */
const DISPLAY_HZ = 144;
/** How long the player is watched, ms. */
const WATCH_MS = 2000;
/**
 * How far the share of animation frames the player drew a picture for may be from the share its
 * rate asks for. The first frame is drawn at once and the frames of a window are whole numbers, so
 * a few frames of two seconds' worth (about 100 to 300) are the whole of the difference.
 */
const SHARE_MARGIN = 0.1;

/** Opens the settings over the library, picks the choice of the preview frame rate and closes them. */
async function choose(value: string, exportFps?: number): Promise<void> {
  await page.click('#settings-button');
  await page.waitForSelector('.settings');
  if (exportFps !== undefined) {
    await page.click('[data-category="video"]');
    await page.waitForSelector('.settings__page[data-category="video"]');
    await page.click(`[data-segmented="fps"] [data-value="${exportFps}"]`);
  }
  await page.click('[data-category="performance"]');
  await page.waitForSelector('.settings__page[data-category="performance"]');
  const select = '[data-setting="preview-rate"] [data-select="preview-rate"]';
  await page.click(`${select} .select__btn`);
  await page.click(`[data-setting="preview-rate"] .menu [role="option"][data-value="${value}"]`);
  await page.waitForSelector(`${select} .select__btn`);
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
}

/** What the Preview frame rate row shows now: its list's button and the line under its name. */
async function rowText(): Promise<{ button: string; note: string }> {
  await page.click('#settings-button');
  await page.click('[data-category="performance"]');
  await page.waitForSelector('.settings__page[data-category="performance"]');
  const row = '[data-setting="preview-rate"]';
  const read = {
    button: (await page.textContent(`${row} .select__btn`)) ?? '',
    note: (await page.textContent(`${row} .setting__desc`).catch(() => '')) ?? '',
  };
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
  return read;
}

/** The share of the page's animation frames the player drew a picture for while it played, and how many frames came a second. */
async function playerShare(): Promise<{ share: number; framesPerSecond: number }> {
  await openPlay(page);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => now.playing);
  const watched = await page.evaluate(async (ms) => {
    const drawnAt = (): number => window.__ordTest!.playback()!.framesDrawn;
    const before = drawnAt();
    const started = performance.now();
    let frames = 0;
    await new Promise<void>((resolve) => {
      const frame = (): void => {
        frames++;
        if (performance.now() - started < ms) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    return { drawn: drawnAt() - before, frames, seconds: (performance.now() - started) / 1000 };
  }, WATCH_MS);
  return {
    share: watched.drawn / watched.frames,
    framesPerSecond: watched.frames / watched.seconds,
  };
}

/** The rate the studio's preview was made at, once the studio is open on the play (the player is left). */
async function studioRate(): Promise<number> {
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  return (await waitForPreview(page, (now) => now.ready)).rate;
}

async function backToLibrary(): Promise<void> {
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
}

/**
 * Checks the player draws pictures for `rate` of every second's frames at most (all of them when
 * the display shows fewer), and the studio's preview was made at `studio`.
 */
async function expectRates(player: number, studio: number): Promise<void> {
  const watched = await playerShare();
  const expected = Math.min(1, player / watched.framesPerSecond);
  expect(
    Math.abs(watched.share - expected),
    `share ${watched.share} at ${watched.framesPerSecond} frames a second, for ${player} fps`,
  ).toBeLessThan(SHARE_MARGIN);
  expect(await studioRate()).toBe(studio);
  await backToLibrary();
}

beforeAll(async () => {
  app = await launchWithLongMap();
  page = app.page;
  await page.evaluate((hz) => {
    window.__ordTestPreviewRate = hz;
  }, DISPLAY_HZ);
}, 300_000);

afterAll(async () => {
  await app?.launched.close();
});

describe('the Preview frame rate setting', () => {
  it('is 60 fps in the studio and the player until it is changed', async () => {
    expect(await rowText()).toEqual({ button: '60 fps (default)', note: '' });
    await expectRates(60, 60);
  }, 120_000);

  it('halves both at 30 fps and says what it costs', async () => {
    await choose('30');
    expect((await rowText()).note).toBe(
      'Motion in the preview is less smooth. The export is not affected.',
    );
    await expectRates(30, 30);
  }, 120_000);

  it('follows the display in both when asked to', async () => {
    await choose('display');
    expect(await rowText()).toEqual({
      button: `Match display (${DISPLAY_HZ} Hz)`,
      note: `2.4× the drawing work of 60 fps on this ${DISPLAY_HZ} Hz display.`,
    });
    await expectRates(DISPLAY_HZ, DISPLAY_HZ);
  }, 120_000);

  it('follows the export in the studio, and is 60 in the player, which has no export', async () => {
    await choose('export', 30);
    expect((await rowText()).button).toBe('Match the export (30 fps)');
    await expectRates(60, 30);
  }, 120_000);

  it('gives the default back', async () => {
    await choose('60');
    expect(await rowText()).toEqual({ button: '60 fps (default)', note: '' });
    await expectRates(60, 60);
  }, 120_000);
});
