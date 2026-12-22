// End-to-end check of the studio's layout on a synthetic map played by Auto: the borders between
// the panels are dragged (smallest sizes, double-click for the default, kept in the prefs and
// following the window), the key under the backquote gives the screen to the panel under the
// pointer and back, the timeline's toolbar stays on one line at 1280×720 with the less used buttons
// in the "⋯" menu, and the tracks can be made compact. Screenshots of the real window sizes
// (1920×1080 and 1280×720) go to test-results/e2e.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedPrefs } from './saved.ts';
import { saveShot } from './shots.ts';

/** The panels the borders resize. */
const STUDIO_PANELS = ['.studio-lib', '.studio-insp', '[data-studio="timeline"]'];

let launched: LaunchedApp;
let page: Page;

const shot = (name: string): Promise<unknown> =>
  saveShot(page, name, { stable: ['.playback-stage canvas', '[data-studio="timeline"]'] });

/** The size of a panel, pixels. */
async function size(selector: string): Promise<{ width: number; height: number }> {
  const box = (await page.locator(selector).boundingBox())!;
  return { width: Math.round(box.width), height: Math.round(box.height) };
}

/** Drags the border `name` by (`dx`, `dy`) pixels from its middle. */
async function dragBorder(name: string, dx: number, dy: number): Promise<void> {
  const box = (await page.locator(`[data-border="${name}"]`).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
  await waitForStableLayout(page, STUDIO_PANELS);
}

/** The studio's sizes as the prefs keep them. */
async function savedLayout(): Promise<{
  library: number | null;
  inspector: number | null;
  timeline: number | null;
  compact: boolean;
}> {
  // The settings hold only what differs from the defaults: nothing of a size that was reset.
  const stored = ((await savedPrefs(page)).studio ?? {}) as object;
  return { library: null, inspector: null, timeline: null, compact: false, ...stored };
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

describe('the panels’ borders', () => {
  it('start at the default sizes, with a border to grab between the panels', async () => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    expect((await size('.studio-lib')).width).toBe(248);
    expect((await size('.studio-insp')).width).toBe(300);
    for (const name of ['library', 'inspector', 'timeline']) {
      expect(await page.locator(`[data-border="${name}"]`).isVisible()).toBe(true);
    }
    await shot('layout-default-1920');
  });

  it('are dragged: the panel follows, with a smallest size, and the size is kept', async () => {
    await dragBorder('library', 120, 0);
    expect((await size('.studio-lib')).width).toBeGreaterThan(340);
    await dragBorder('inspector', -100, 0);
    expect((await size('.studio-insp')).width).toBeGreaterThan(380);
    const before = (await size('.studio-tl')).height;
    await dragBorder('timeline', 0, -120);
    expect((await size('.studio-tl')).height).toBeGreaterThan(before + 100);
    const saved = await savedLayout();
    expect(saved.library).toBeGreaterThan(0.17);
    expect(saved.inspector).toBeGreaterThan(0.19);
    expect(saved.timeline).toBeGreaterThan(0.3);
    await shot('layout-resized-1920');
    // Smallest sizes: a border cannot squeeze a panel under them.
    await dragBorder('library', -1000, 0);
    expect((await size('.studio-lib')).width).toBe(200);
    await dragBorder('timeline', 0, 2000);
    expect((await size('.studio-tl')).height).toBe(180);
  });

  it('go back to the default with a double-click', async () => {
    await page.dblclick('[data-border="library"]');
    await page.dblclick('[data-border="inspector"]');
    await page.dblclick('[data-border="timeline"]');
    await waitForStableLayout(page, STUDIO_PANELS);
    expect((await size('.studio-lib')).width).toBe(248);
    expect((await size('.studio-insp')).width).toBe(300);
    expect(await savedLayout()).toMatchObject({ library: null, inspector: null, timeline: null });
  });

  it('follow the window as shares of it, and are kept through closing the studio', async () => {
    await dragBorder('library', 100, 0);
    const wide = (await size('.studio-lib')).width;
    await page.setViewportSize({ width: 1400, height: 900 });
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    const narrow = (await size('.studio-lib')).width;
    expect(narrow).toBeLessThan(wide);
    expect(narrow).toBeGreaterThanOrEqual(200);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    expect(Math.abs((await size('.studio-lib')).width - narrow)).toBeLessThanOrEqual(1);
    await page.dblclick('[data-border="library"]');
  });
});

describe('the panel under the pointer', () => {
  it('takes the whole screen with the backquote key, and gives it back', async () => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    const screen = await size('.playback');
    const timeline = page.locator('[data-studio="timeline"]');
    await timeline.hover();
    await page.keyboard.press('Backquote');
    await page.waitForSelector('.playback[data-maximized="timeline"]');
    expect((await size('[data-studio="timeline"]')).width).toBe(screen.width);
    expect(await page.locator('.studio-lib').isVisible()).toBe(false);
    await shot('layout-timeline-maximized');
    await page.keyboard.press('Backquote');
    await page.waitForSelector('.playback:not([data-maximized])');
    expect(await page.locator('.studio-lib').isVisible()).toBe(true);
    await page.locator('.studio-insp').hover();
    await page.keyboard.press('Backquote');
    await page.waitForSelector('.playback[data-maximized="inspector"]');
    await page.keyboard.press('Backquote');
    await page.waitForSelector('.playback:not([data-maximized])');
  });
});

describe('the timeline’s toolbar', () => {
  it('is on one line at 1280×720, with the less used buttons in the ⋯ menu', async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    const bar = await size('.studio-tl__tools');
    expect(bar.height).toBeLessThan(36);
    // The tools that always stay are there, and the last two to go.
    for (const name of [
      'select-tool',
      'razor-tool',
      'split',
      'start-here',
      'end-here',
      'snap',
      'zoom-out',
      'zoom-in',
      'fit',
    ]) {
      expect(
        await page.locator(`.studio-tl__tools [data-studio="${name}"]`).isVisible(),
        name,
      ).toBe(true);
    }
    for (const name of ['undo', 'redo']) {
      expect(
        await page.locator(`.studio-tl__tools [data-studio="${name}"]`).isVisible(),
        name,
      ).toBe(true);
    }
    // Nothing is cut off at the right: the last thing in the bar is inside it.
    const tools = (await page.locator('.studio-tl__tools').boundingBox())!;
    const length = (await page.locator('.studio-tl__tools .tl-length').boundingBox())!;
    expect(length.x + length.width).toBeLessThanOrEqual(tools.x + tools.width + 1);
    const hidden = await page.locator('.studio-tl__tools > [hidden]').count();
    await page.click('[data-studio="more"]');
    await page.waitForSelector('.menu [data-item="track-height"]');
    expect(await page.locator('.menu [data-item]').count()).toBe(hidden + 1);
    await shot('layout-toolbar-1280');
    await page.keyboard.press('Escape');
    expect(await page.textContent('.tl-tool[data-studio="split"]')).toBe('Split');
  });

  it('makes the tracks compact from the menu, and keeps it', async () => {
    const row = page.locator('[data-row="track"]').first();
    const regular = (await row.boundingBox())!.height;
    await page.click('[data-studio="more"]');
    await page.click('.menu [data-item="track-height"]');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-studio="timeline"]')?.getAttribute('data-density') ===
        'compact',
    );
    expect((await row.boundingBox())!.height).toBeLessThan(regular);
    expect((await savedLayout()).compact).toBe(true);
    await shot('layout-compact-1280');
    await page.click('[data-studio="more"]');
    await page.click('.menu [data-item="track-height"]');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-studio="timeline"]')?.getAttribute('data-density') ===
        'regular',
    );
    expect((await savedLayout()).compact).toBe(false);
  });

  it('shows all its buttons with their names at 1920×1080', async () => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    expect(await page.locator('.studio-tl__tools > [hidden]').count()).toBe(0);
    expect(await page.locator('.studio-tl__tools .tl-tool__label:visible').count()).toBeGreaterThan(
      8,
    );
    await shot('layout-toolbar-1920');
  });
});
