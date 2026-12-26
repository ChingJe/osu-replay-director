// The save state in the studio's header.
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
import { describeScreen, leaveToLibrary } from './screen-report.ts';
import { expectReadableNotice, expectWholeBar, givingWidths } from './top-bar.ts';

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

/**
 * Waits for the chip to show `wanted`. When it does not in time, the failure says where the screen
 * is (see `describeScreen`) and what the chip shows.
 */
async function waitForState(wanted: string, timeout = 30_000): Promise<void> {
  try {
    await page.waitForFunction(
      ([selector, want]) =>
        document.querySelector<HTMLElement>(selector as string)?.dataset.state === want,
      [chip, wanted],
      { timeout },
    );
  } catch (error) {
    const where = await describeScreen(page).catch((reason: unknown) => `unreadable: ${reason}`);
    const shown = await page
      .evaluate((selector) => {
        const node = document.querySelector<HTMLElement>(selector);
        return node === null ? 'missing' : `${node.dataset.state ?? '?'} "${node.textContent}"`;
      }, chip)
      .catch(() => 'unreadable');
    throw new Error(
      `The save state did not become "${wanted}" within ${timeout} ms; the chip shows ${shown}. The screen: ${where}`,
      { cause: error },
    );
  }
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
          await waitForState('saved');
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
        await expectWholeBar(page, `${width} ${label}`);
        if (label === 'saved') {
          expect(await page.getAttribute(chip, 'data-tip')).toMatch(/^Saved · just now\. /);
        }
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
    await waitForState('saving');
    expect(await text()).toBe('Saving…');
    await shot('studio-save-saving');
    await waitForState('saved', 10_000);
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
    await waitForState('flash');
    expect(await text()).toBe('Saved');
    // A draft got its file, with no change made.
    expect(await hasFile()).toBe(true);
    await shot('studio-save-flash');
    await waitForState('saved', 10_000);
    expect(await text()).toBe('Saved · just now');
    // Again with a file: the same.
    await page.keyboard.press('Control+KeyS');
    await waitForState('flash');
    expect((await lastSavedProject(page))?.id).toMatch(/^[0-9a-z]{12}$/);
  });

  it.skipIf(process.platform === 'win32')(
    'says "Save failed · Retry" when the library cannot be written, and a click tries again',
    async () => {
      await open();
      await page.keyboard.press('Control+KeyS');
      await waitForState('flash');
      await chmod(path.join(launched!.dataDir, 'projects'), 0o500);
      await edit();
      await waitForState('failed', 10_000);
      expect(await text()).toBe('Save failed · Retry');
      await shot('studio-save-failed');
      for (const [width, height] of [
        [1280, 720],
        [1536, 864],
      ] as const) {
        await page.setViewportSize({ width, height });
        await expectWholeBar(page, `${width} failed`);
        expect(await text()).toBe('Save failed · Retry');
        await saveShot(page, `studio-save-bar-${width}-failed`, {
          clip: { x: 0, y: 0, width, height: 44 },
        });
      }
      // Ctrl+S on a failure does not claim a save.
      await page.keyboard.press('Control+KeyS');
      // A quiet time: the chip must not turn to "saved" (a longer time is only safer).
      await quietFor(QUIET_MS);
      expect(await state()).toBe('failed');
      await chmod(path.join(launched!.dataDir, 'projects'), 0o700);
      await page.locator(chip).click();
      await waitForState('saved', 10_000);
      expect(await text()).toBe('Saved · just now');
    },
  );

  it.skipIf(process.platform === 'win32')(
    'gives a notice no room of the controls, at any width and in any state',
    async () => {
      await open();
      // Sixty notices are shown: none is waited for while it fades in.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const clear = () =>
        page.evaluate(() => {
          for (const toast of document.querySelectorAll('.toast')) toast.remove();
        });
      const showNotice = () =>
        page.evaluate(() => {
          window.__ordTestToast!(
            '“Curves and marks” applied · the skin “Far Away” could not be read, so its picture is not used',
            'warning',
            { durationMs: 60_000, action: { label: 'Undo', run: () => undefined } },
          );
        });
      const checkWidths = async (label: string) => {
        for (const width of [1280, 1366, 1400, 1440, 1500, 1536, 1600, 1640, 1760, 1920]) {
          const what = `${width} ${label}`;
          await page.setViewportSize({ width, height: 864 });
          await clear();
          await expectWholeBar(page, what);
          const without = await givingWidths(page);
          await showNotice();
          await expectReadableNotice(page, what);
          await expectWholeBar(page, `${what}, with a notice`);
          expect(await givingWidths(page), `${what}: the widths with a notice`).toEqual(without);
          if ([1280, 1536, 1920].includes(width)) {
            await saveShot(page, `studio-save-notice-${width}-${label}`, {
              clip: { x: 0, y: 0, width, height: 60 },
            });
          }
        }
        await clear();
        await page.setViewportSize({ width: 1920, height: 1080 });
      };
      await checkWidths('draft');
      await page.keyboard.press('Control+KeyS');
      await waitForState('saved', 10_000);
      await checkWidths('saved');
      await chmod(path.join(launched!.dataDir, 'projects'), 0o500);
      await edit();
      await waitForState('failed', 10_000);
      await checkWidths('failed');
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.click('[data-studio] button[data-help="studio"]');
      await page.click('[data-help-manual="studio"]');
      await page.waitForSelector('body[data-manual="open"]');
      await showNotice();
      await expectReadableNotice(page, '1280 failed, beside the manual');
      await saveShot(page, 'studio-save-notice-manual', {
        clip: { x: 0, y: 0, width: 1280, height: 60 },
      });
    },
  );

  it('opens as an unsaved draft when its file was deleted on disk while it was not open', async () => {
    await open();
    await page.keyboard.press('Control+KeyS');
    await waitForState('saved', 10_000);
    expect(await hasFile()).toBe(true);
    await leaveToLibrary(page);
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
    await waitForState('saved', 10_000);
    expect(await hasFile()).toBe(true);
    expect(launched!.consoleErrors).toEqual([]);
  });
});
