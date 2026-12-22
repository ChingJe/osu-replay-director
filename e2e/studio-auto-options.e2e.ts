// End-to-end check of Auto's options inside the studio: "Auto options" in the top bar opens the
// natural cursor's panel, floating over the monitor (the studio's grid has no column for it), a
// change in it regenerates the play and the monitor draws the new cursor, and the button or Esc
// closes it again; and what it changes is the project's Auto play, not the settings'.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { playStart, waitForPreview } from './preview-rig.ts';
import { openAutoStudio } from './studio-elements.ts';
import { saveShot } from './shots.ts';
import { savedPrefs, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { rulerBox, savedTimeline } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

/** Waits until Auto has been generated `count` times in this playback. */
function generated(count: number, timeout = 30_000): Promise<PlaybackSnapshot> {
  return waitForPlayback(page, (state) => (state.autoGenerations?.count ?? 0) >= count, timeout);
}

describe("Auto's options in the studio", () => {
  it('opens the natural cursor panel over the monitor', async () => {
    expect(await page.isVisible('[data-player="auto-options"]')).toBe(true);
    expect(await page.getAttribute('.natural-panel-host', 'data-open')).toBeNull();
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]', { state: 'visible' });
    await waitForStableLayout(page, ['.natural-panel-host', '.playback-view']);
    expect(await page.getAttribute('[data-player="auto-options"]', 'aria-expanded')).toBe('true');
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      return {
        panel: box('.natural-panel-host').toJSON(),
        view: box('.playback-view').toJSON(),
        inspector: box('.studio-insp').toJSON(),
        width: window.innerWidth,
        height: window.innerHeight,
      };
    });
    // On the monitor, whole in the window, and the monitor keeps its place.
    expect(boxes.panel.width).toBeGreaterThan(200);
    expect(boxes.panel.left).toBeGreaterThanOrEqual(boxes.view.left);
    expect(boxes.panel.right).toBeLessThanOrEqual(boxes.view.right + 0.5);
    expect(boxes.panel.top).toBeGreaterThanOrEqual(boxes.view.top - 0.5);
    expect(boxes.panel.bottom).toBeLessThanOrEqual(boxes.height);
    expect(boxes.view.right).toBeLessThanOrEqual(boxes.inspector.left + 0.5);
    // It is what the player's panel is: the same controls, and the picture is not covered by
    // anything else at its centre.
    expect(await page.isVisible('[data-select="natural-preset"]')).toBe(true);
    await saveShot(page, 'studio-auto-options');
  });

  /** The pixels of the picture the preview has drawn exactly. */
  async function monitorPicture(): Promise<string> {
    return (await waitForPreview(page, (now) => now.exact)).hash!;
  }

  /** Waits until the picture the preview draws exactly satisfies `ok` (the redraw follows a change). */
  async function pictureWhen(ok: (hash: string) => boolean): Promise<string> {
    return untilValue(monitorPicture, ok, { intervalMs: 100 });
  }

  async function pickPreset(id: string): Promise<void> {
    await page.click('[data-select="natural-preset"] .select__btn');
    await page.click(`[data-select="natural-preset"] [role="option"][data-value="${id}"]`);
  }

  it('regenerates the play when an option changes; the monitor draws the new cursor', async () => {
    // Between two objects, where the paths of two presets differ.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.natural-panel-host[data-open]', { state: 'detached' });
    // The studio's transport has no five-second jump: a click on the ruler moves the playhead, to
    // four seconds into the play (the cards before it take the first seconds of the video).
    const ruler = await rulerBox(page);
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    await page.mouse.click(
      ruler.x + (playStart(await savedTimeline(page)) + 4000) * px,
      ruler.y + ruler.height / 2,
    );
    // The player's time follows the preview's: the play's own time, from its start.
    const paused = await waitForPlayback(page, (state) => !state.playing && state.time > 3000);
    const original = await monitorPicture();
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]', { state: 'visible' });
    const count = paused.autoGenerations?.count ?? 0;
    await pickPreset('loose');
    const loose = await generated(count + 1);
    expect(loose.autoGenerations?.checksum).not.toBe(0);
    expect(loose.playing).toBe(false);
    expect(loose.time).toBeCloseTo(paused.time, 3);
    await pictureWhen((hash) => hash !== original);
    // The default preset again: the picture is the one it was.
    await pickPreset('conservative');
    const back = await generated(count + 2);
    expect(back.autoGenerations?.checksum).not.toBe(loose.autoGenerations?.checksum);
    await pictureWhen((hash) => hash === original);
    expect(await page.isVisible('[data-studio="timeline"]')).toBe(true);
  });

  it('takes a drag of a slider back on Esc, the panel still open and nothing to undo', async () => {
    const slider = page.locator('[data-option="waitActivity"]');
    await slider.scrollIntoViewIfNeeded();
    const was = await slider.inputValue();
    const steps = await page.getAttribute('[data-studio="undo"]', 'data-tip');
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 4, y);
    await page.mouse.down();
    await page.mouse.move(box.x + (3 * box.width) / 4, y, { steps: 4 });
    await expect.poll(() => slider.inputValue()).not.toBe(was);
    await page.keyboard.press('Escape');
    await expect.poll(() => slider.inputValue()).toBe(was);
    await page.mouse.move(box.x + box.width / 2, y, { steps: 2 });
    await page.mouse.up();
    expect(await slider.inputValue()).toBe(was);
    expect(await page.getAttribute('.natural-panel-host', 'data-open')).not.toBeNull();
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toBe(steps);
  });

  it('makes no step of a drag of the thumb that is let go where it began', async () => {
    const slider = page.locator('[data-option="waitActivity"]');
    await slider.scrollIntoViewIfNeeded();
    const was = await slider.inputValue();
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    const tipOf = (button: string) => page.getAttribute(`[data-studio="${button}"]`, 'data-tip');
    // From the slider's start, which the way back reaches exactly.
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x - 20, y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => slider.inputValue()).toBe('0');
    await slider.press('ArrowRight');
    await page.click('[data-studio="undo"]');
    await expect.poll(() => slider.inputValue()).toBe('0');
    const undo = await tipOf('undo');
    const redo = await tipOf('redo');
    // The thumb is 14 px wide.
    await page.mouse.move(box.x + 7, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 4 });
    await expect.poll(() => slider.inputValue()).not.toBe('0');
    await page.mouse.move(box.x - 20, y, { steps: 4 });
    await expect.poll(() => slider.inputValue()).toBe('0');
    await page.mouse.up();
    expect(await tipOf('undo')).toBe(undo);
    expect(await tipOf('redo')).toBe(redo);
    await page.click('[data-studio="undo"]');
    await expect.poll(() => slider.inputValue()).toBe(was);
  });

  it('closes with the button and opens again', async () => {
    // The panel is still open from the step before.
    expect(await page.getAttribute('.natural-panel-host', 'data-open')).not.toBeNull();
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]', { state: 'detached' });
    expect(await page.getAttribute('[data-player="auto-options"]', 'aria-expanded')).toBe('false');
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]', { state: 'visible' });
  });
});

describe("Auto's play belongs to the project", () => {
  const style = (saved: SavedProject): string | undefined =>
    (saved.project.auto as { cursor: { style: string } } | null)?.cursor.style;

  async function pickCursor(value: string): Promise<void> {
    await page.click('[data-select="player-cursor"] .select__btn');
    await page.click(`[data-select="player-cursor"] [role="option"][data-value="${value}"]`);
  }

  const shownCursor = (): Promise<string> =>
    page.locator('[data-select="player-cursor"] .select__btn').innerText();

  it('seeded the project with the settings, and a change of the cursor reaches the project only', async () => {
    // The project was made with the settings' play: the natural cursor, no mods.
    const made = await savedProjectWhen(page, (saved) => saved.project.auto != null);
    expect(made.project.auto).toMatchObject({ cursor: { style: 'natural' }, mods: [] });
    const count = (await waitForPlayback(page, () => true)).autoGenerations?.count ?? 0;
    await pickCursor('lazer');
    await generated(count + 1);
    const saved = await savedProjectWhen(page, (now) => style(now) === 'lazer');
    expect(style(saved)).toBe('lazer');
    // The settings still have the default cursor.
    const prefs = await savedPrefs(page);
    expect((prefs.auto as { cursor?: { style?: string } } | undefined)?.cursor?.style).not.toBe(
      'lazer',
    );
  });

  it('is a step of the history of the studio: undo gives the cursor back, redo does it again', async () => {
    const before = (await waitForPlayback(page, () => true)).autoGenerations?.count ?? 0;
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (saved) => style(saved) === 'natural');
    await generated(before + 1);
    expect(await shownCursor()).toMatch(/Natural/);
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedProjectWhen(page, (saved) => style(saved) === 'lazer');
    await generated(before + 2);
    expect(await shownCursor()).toMatch(/lazer/);
  });

  it('is kept: the studio opens again with the cursor of the project, whatever the settings are', async () => {
    const lazerChecksum = (await waitForPlayback(page, () => true)).autoGenerations?.checksum;
    expect(lazerChecksum).not.toBe(0);
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    if ((await page.$('.playback[data-studio]')) === null) await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    // The playback is loaded with the project's cursor at once (the player draws the project, so
    // it is not worked out again once the studio opens), which is not the settings': the play it
    // started with is the one the lazer cursor made.
    const reopened = await waitForPlayback(page, () => true, 30_000);
    expect(reopened.autoGenerations?.checksum).toBe(lazerChecksum);
    expect(await shownCursor()).toMatch(/lazer/);
    expect(style(await savedProjectWhen(page, (saved) => saved.project.auto != null))).toBe(
      'lazer',
    );
  });
});
