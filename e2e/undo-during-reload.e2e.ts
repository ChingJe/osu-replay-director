// End-to-end check that an undo pressed while the playback is loading again for a change of the
// look is kept: the first gameplay clip's skin is changed (and Skip intro switched, which moves
// where the play starts), and Ctrl+Z is pressed twice at once
// (the skin and the edit before it) without waiting for the playback. When the playback is ready
// the project, as the file has it, is what it was before both steps.
import { playfieldClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { waitForInspector } from './inspector.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';

let launched: LaunchedApp;
let page: Page;

/** Where the play is cut, ms after the play starts. */
const CUT_MS = 2000;

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** What a step of the history can change in the saved project (the measured loudness is no step). */
const stepsOf = (saved: SavedProject): string => {
  const { loudness: _loudness, ...rest } = saved.project;
  return JSON.stringify(rest);
};

const ready = (): Promise<unknown> =>
  page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });

/** Presses Ctrl+Z `times` times, one key after the other and without waiting for anything. */
async function undoAtOnce(times: number): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let press = 0; press < times; press++) await page.keyboard.press('Control+KeyZ');
}

describe('an undo while the playback loads again for a skin', () => {
  it('is not lost: two undos at once give back the project from before both steps', async () => {
    const before = await savedProject(page);
    const [first] = playfieldClipsOf(before.project.timeline);
    const cut = onFrameGrid(playStart(before.project.timeline)) + CUT_MS;
    expect(
      await page.evaluate(
        ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id!], at: at!, alone: false }),
        [first!.id, cut] as const,
      ),
    ).toBeNull();
    await savedProjectWhen(page, (now) => playfieldClipsOf(now.project.timeline).length === 2);
    await ready();
    expect(
      await page.evaluate(
        (id) =>
          window.__ordTestEdit!({
            op: 'setPlayfieldLook',
            clips: [id],
            patch: { skinId: 'builtin:flat' },
          }),
        first!.id,
      ),
    ).toBeNull();
    await undoAtOnce(2);
    await ready();
    // The playback made for the skin is replaced by one made for the skin the undo gave back.
    await page.waitForFunction(() =>
      document.querySelector('[data-select="player-skin"] .val')?.textContent?.startsWith('Clean'),
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const after = await savedProjectWhen(
      page,
      (now) => playfieldClipsOf(now.project.timeline).length === 1,
    );
    expect(stepsOf(after)).toBe(stepsOf(before));
  });

  it('is not lost either when the step moves where the play starts (Skip intro)', async () => {
    await page.keyboard.press('Escape');
    await waitForInspector(page, 'project');
    const before = await savedProject(page);
    expect(before.project.skipIntro).toBe(true);
    await page.click('[data-switch="project-skipIntro"]');
    await undoAtOnce(1);
    await ready();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-switch="project-skipIntro"]')
          ?.getAttribute('aria-checked') === 'true',
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    expect(stepsOf(await savedProject(page))).toBe(stepsOf(before));
  });

  it('is taken after a load that failed too: it gives back the skin that could not be loaded', async () => {
    await page.keyboard.press('Escape');
    const before = await savedProject(page);
    const [first] = playfieldClipsOf(before.project.timeline);
    // Neither the chosen skin nor the default one loads: the playback ends on its error screen.
    await page.evaluate(() => {
      window.__ordTestFailSkins = ['builtin:clean', 'builtin:neon', 'builtin:flat'];
    });
    expect(
      await page.evaluate(
        (id) =>
          window.__ordTestEdit!({
            op: 'setPlayfieldLook',
            clips: [id],
            patch: { skinId: 'builtin:flat' },
          }),
        first!.id,
      ),
    ).toBeNull();
    await page.waitForSelector('.playback[data-state="error"]', { timeout: 60_000 });
    // The failure was asked for: the page says so on the console, which is not an error here.
    const asked = launched.consoleErrors.filter((text) => text.includes('made to fail by a test'));
    expect(asked.length).toBeGreaterThan(0);
    for (const text of asked)
      launched.consoleErrors.splice(launched.consoleErrors.indexOf(text), 1);
    await page.evaluate(() => {
      window.__ordTestFailSkins = [];
    });
    await undoAtOnce(1);
    await ready();
    await page.waitForFunction(() =>
      document.querySelector('[data-select="player-skin"] .val')?.textContent?.startsWith('Clean'),
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    expect(stepsOf(await savedProject(page))).toBe(stepsOf(before));
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
