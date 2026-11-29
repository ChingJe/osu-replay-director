// End-to-end check of the save state in the studio's header: "Unsaved draft" for a play with no
// project file, "Saving…" then "Saved · just now" after a change, Ctrl+S writing at once (making
// the file of a draft) with "Saved" lit for a moment, and "Save failed · Retry" when the library
// folder cannot be written (a click tries again). Screenshots go to test-results/e2e.
import { chmod, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterEach, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { lastSavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';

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
  await saveShot(page, name, { clip: topBar() });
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

/** Deletes the first scene clip of the cards track: an edit of the project. */
async function edit(): Promise<void> {
  await page.locator('[data-lane="cards"] [data-kind="scene"]').first().click();
  await page.keyboard.press('Delete');
}

/** How long the chip is watched for a change that must not happen. */
const QUIET_MS = 500;

describe('the save state in the header', () => {
  it('stays readable in full on a narrow window, the name taking the title’s place', async () => {
    await open();
    for (const [width, height] of [
      [1280, 720],
      [1536, 864],
    ] as const) {
      await page.setViewportSize({ width, height });
      await waitForStableLayout(page, [chip, '.playback-top']);
      // A draft first (once), then saved with Ctrl+S.
      const states = (width === 1280 ? ['draft', 'saved'] : ['saved']) as ('draft' | 'saved')[];
      for (const label of states) {
        const act = label === 'draft' ? async () => {} : () => page.keyboard.press('Control+KeyS');
        await act();
        if (label === 'saved') {
          await page.waitForFunction(
            (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'saved',
            chip,
          );
          await waitForStableLayout(page, [chip, '.playback-top']);
        }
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
        await saveShot(page, `studio-save-bar-${width}-${label}`, {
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
    // A quiet time: the chip must not turn to "saved" (a longer time is only safer).
    await quietFor(QUIET_MS);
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

  it('opens as an unsaved draft when its file was deleted on disk while it was not open', async () => {
    await open();
    await page.keyboard.press('Control+KeyS');
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'saved',
      chip,
      { timeout: 10_000 },
    );
    expect(await hasFile()).toBe(true);
    await page.click('button:has-text("Library")');
    await page.waitForSelector('.library-top');
    // The file goes in the file manager's way: the app is not told.
    const folder = path.join(launched!.dataDir, 'projects');
    const files = await readdir(folder);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) await rm(path.join(folder, file), { force: true });
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    if ((await page.locator('.playback[data-studio]').count()) === 0)
      await page.keyboard.press('KeyE');
    await page.waitForSelector(chip);
    expect(await state()).toBe('draft');
    expect(await text()).toBe('Unsaved draft');
    expect(await hasFile()).toBe(false);
    // Nothing breaks: the next change makes a file again.
    await edit();
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLElement>(selector)?.dataset.state === 'saved',
      chip,
      { timeout: 10_000 },
    );
    expect(await hasFile()).toBe(true);
    expect(launched!.consoleErrors).toEqual([]);
  });
});
