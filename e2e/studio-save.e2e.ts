// End-to-end check of the save state in the studio's header: "Unsaved draft" for a play with no
// project file, "Saving…" then "Saved · just now" after a change, Ctrl+S writing at once (making
// the file of a draft) with "Saved" lit for a moment, and "Save failed · Retry" when the library
// folder cannot be written (a click tries again). Screenshots go to test-results/e2e.
import { chmod } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterEach, describe, expect, it } from 'vitest';
import { invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { lastSavedProject } from './saved.ts';

let launched: LaunchedApp | null = null;
let page: Page;

afterEach(async () => {
  if (launched !== null) {
    // A folder made read-only by a test must be deletable again.
    await chmod(path.join(launched.dataDir, 'projects'), 0o700).catch(() => {});
    await launched.close();
    launched = null;
  }
});

const chip = '[data-studio="save-status"]';

async function open(): Promise<void> {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForSelector(chip);
}

const state = (): Promise<string | undefined> =>
  page.locator(chip).evaluate((node) => (node as HTMLElement).dataset.state);
const text = (): Promise<string> => page.locator(chip).innerText();

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage .preview-canvas']);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`), clip: topBar() });
}

/** The top bar's strip of the page, for the screenshots of the chip. */
function topBar(): { x: number; y: number; width: number; height: number } {
  return { x: 0, y: 0, width: 1920, height: 44 };
}

/** The file of the open play's project: whether the library has it. */
async function hasFile(): Promise<boolean> {
  const id = (await page.evaluate(() => window.__ordTestProject?.()))!.id;
  return id !== null && (await invoke(page, 'projects.get', { id })).status === 'ok';
}

/** Deletes the first scene clip of the main track: an edit of the project. */
async function edit(): Promise<void> {
  await page.locator('[data-lane="main"] [data-kind="scene"]').first().click();
  await page.keyboard.press('Delete');
}

describe('the save state in the header', () => {
  it('stays readable in full on a narrow window, the name taking the title’s place', async () => {
    await open();
    for (const [width, height] of [
      [1280, 720],
      [1536, 864],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(500);
      // A draft first (once), then saved with Ctrl+S.
      const states = (width === 1280 ? ['draft', 'saved'] : ['saved']) as ('draft' | 'saved')[];
      for (const label of states) {
        const act = label === 'draft' ? async () => {} : () => page.keyboard.press('Control+KeyS');
        await act();
        await page.waitForTimeout(label === 'saved' ? 2200 : 0);
        const box = await page.locator(chip).evaluate((node) => ({
          cut: node.scrollWidth > node.clientWidth + 1,
          right: node.getBoundingClientRect().right,
          text: node.textContent,
        }));
        expect(box.cut, `${width} ${label}: the state is cut`).toBe(false);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.text).toBe(label === 'draft' ? 'Unsaved draft' : 'Saved · just now');
        // The bar itself does not overflow; the name (the version's menu) stands where the title was.
        const bar = await page.locator('.playback-top').evaluate((node) => ({
          over: node.scrollWidth > node.clientWidth + 1,
          title: (node.querySelector('.playback-title') as HTMLElement).clientWidth,
          name: (node.querySelector('[data-studio="project-name"]') as HTMLElement).clientWidth,
        }));
        expect(bar.over, `${width} ${label}: the bar overflows`).toBe(false);
        expect(bar.title, `${width} ${label}: the title is still there`).toBe(0);
        expect(bar.name, `${width} ${label}: the name is gone`).toBeGreaterThan(30);
        await page.screenshot({
          path: path.join(screenshotDir, `studio-save-bar-${width}-${label}.png`),
          clip: { x: 0, y: 0, width, height: 44 },
        });
      }
    }
  });

  it('says "Unsaved draft" for a play with no file, then saves with the first change', async () => {
    await open();
    expect(await state()).toBe('draft');
    expect(await text()).toBe('Unsaved draft');
    expect(await page.locator('[data-studio="project-name"]').getAttribute('data-draft')).toBe(
      'true',
    );
    expect(await hasFile()).toBe(false);
    await shot('studio-save-draft');
    await edit();
    // A moment after the change it is written: "Saving…", then "Saved · just now".
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'saving',
      chip,
    );
    expect(await text()).toBe('Saving…');
    await shot('studio-save-saving');
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'saved',
      chip,
      { timeout: 10_000 },
    );
    expect(await text()).toBe('Saved · just now');
    expect(await hasFile()).toBe(true);
    expect(await page.locator('[data-studio="project-name"]').getAttribute('data-draft')).toBe(
      'false',
    );
    await shot('studio-save-saved');
  });

  it('writes at once with Ctrl+S, lights "Saved" for a moment, then goes back to the time', async () => {
    await open();
    await page.keyboard.press('Control+KeyS');
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'flash',
      chip,
    );
    expect(await text()).toBe('Saved');
    // A draft got its file, with no change made.
    expect(await hasFile()).toBe(true);
    await shot('studio-save-flash');
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'saved',
      chip,
      { timeout: 10_000 },
    );
    expect(await text()).toBe('Saved · just now');
    // Again with a file: the same.
    await page.keyboard.press('Control+KeyS');
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'flash',
      chip,
    );
    expect((await lastSavedProject(page))?.id).toMatch(/^[0-9a-z]{12}$/);
  });

  it('says "Save failed · Retry" when the library cannot be written, and a click tries again', async () => {
    if (process.platform === 'win32') return;
    await open();
    await page.keyboard.press('Control+KeyS');
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'flash',
      chip,
    );
    await chmod(path.join(launched!.dataDir, 'projects'), 0o500);
    await edit();
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'failed',
      chip,
      { timeout: 10_000 },
    );
    expect(await text()).toBe('Save failed · Retry');
    await shot('studio-save-failed');
    // Ctrl+S on a failure does not claim a save.
    await page.keyboard.press('Control+KeyS');
    await page.waitForTimeout(400);
    expect(await state()).toBe('failed');
    await chmod(path.join(launched!.dataDir, 'projects'), 0o700);
    await page.locator(chip).click();
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'saved',
      chip,
      { timeout: 10_000 },
    );
    expect(await text()).toBe('Saved · just now');
  });
});
