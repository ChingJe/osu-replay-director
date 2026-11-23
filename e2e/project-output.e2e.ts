// End-to-end check that the exported video is the project: the player's Hide UI (H) is a view
// toggle that never reaches a job and has no button or key in the studio; the eye of a video track
// is its output switch (one control, no preview-only state) and reaches the job; and the project
// keeps its skin, which the player's own choice does not change.
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio, playerJob } from './studio-elements.ts';
import { waitForPlayback } from './player.ts';
import { openStudioWith } from './preview-setup.ts';

let launched: LaunchedApp;
let page: Page;

const SKIN = '[data-select="player-skin"] .val';
const CLEAN = 'Clean (built-in)';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

/** The video track `id` of `job`. */
function trackOf(job: ExportJob, id: string): ExportJob['timeline']['video'][number] {
  const track = job.timeline.video.find((entry) => entry.id === id);
  if (track === undefined) throw new Error(`The job has no track ${id}`);
  return track;
}

/** The job the export dialog queues for what the player has (the key goes to the page, not to a control). */
async function jobNow(): Promise<ExportJob> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return playerJob(page);
}

/** Leaves the studio for the player's view (E), or goes back into it. */
async function toggleStudio(open: boolean): Promise<void> {
  await page.keyboard.press('KeyE');
  await page.waitForSelector(open ? '.playback[data-studio]' : '.playback:not([data-studio])');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  if (open) await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });
}

describe('the player’s Hide UI', () => {
  it('has no button in the studio, and not the five-second jumps either', async () => {
    for (const control of ['hideHud', 'back5', 'forward5']) {
      expect(await page.isVisible(`[data-player="${control}"]`), control).toBe(false);
    }
    for (const control of ['frameBack', 'frameForward', 'play']) {
      expect(await page.isVisible(`[data-player="${control}"]`), control).toBe(true);
    }
    await saveShot(page, 'ux2-studio-transport');
  });

  it('is not part of an exported video', async () => {
    await toggleStudio(false);
    await page.keyboard.press('KeyH');
    await page.waitForSelector('[data-player="hideHud"][aria-pressed="true"]');
    await saveShot(page, 'ux2-player-hud-hidden');
    const job = await jobNow();
    const shown = job.look.layout.elements.filter((element) => element.visible);
    expect(shown.length).toBeGreaterThan(1);
    expect(shown.map((element) => element.id)).toContain('pp');
    const elementClips = job.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'element' && !clip.disabled);
    expect(elementClips.length).toBeGreaterThan(1);
    // Back as it was.
    await page.keyboard.press('KeyH');
    await page.waitForSelector('[data-player="hideHud"][aria-pressed="false"]');
  });

  it('does nothing in the studio', async () => {
    await toggleStudio(true);
    await page.keyboard.press('KeyH');
    expect(await page.getAttribute('[data-player="hideHud"]', 'aria-pressed')).toBe('false');
  });
});

describe('the eye of a video track', () => {
  const EYE = '[data-act="hide"][data-track="playfield"]';

  it('is the only output switch of the row', async () => {
    expect(await page.locator('[data-act="disable"]').count()).toBe(0);
    expect(await page.locator('[data-badge="hidden"]').count()).toBe(0);
    expect(await page.getAttribute(EYE, 'data-tip')).toContain('preview and the export');
  });

  it('switches the track off in the export too, and undo brings it back', async () => {
    expect(trackOf(await jobNow(), 'playfield').disabled).toBe(false);
    await page.click(EYE);
    await page.waitForSelector(`${EYE}[aria-pressed="true"]`);
    await saveShot(page, 'ux2-track-eye-off');
    expect(trackOf(await jobNow(), 'playfield').disabled).toBe(true);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector(`${EYE}[aria-pressed="false"]`);
    expect(trackOf(await jobNow(), 'playfield').disabled).toBe(false);
  });

  it('is in the menu of the track as one entry, with the history saying Hide and Show', async () => {
    await page.click('.tl-head--track[data-track="playfield"]', { button: 'right' });
    await page.waitForSelector('[role="menu"] [data-item="hide"]');
    expect(await page.locator('[role="menu"] [data-item="disable"]').count()).toBe(0);
    await page.click('[role="menu"] [data-item="hide"]');
    await page.waitForSelector(`${EYE}[aria-pressed="true"]`);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector(`${EYE}[aria-pressed="false"]`);
  });
});

describe('the skin of a project', () => {
  it('stays the project’s when the player’s choice changes, and is chosen in the studio', async () => {
    // The project was made with the player's skin; the player then chooses another.
    expect(await page.textContent(SKIN)).toBe(CLEAN);
    await toggleStudio(false);
    await page.click('[data-select="player-skin"] .select__btn');
    await page.click('[data-select="player-skin"] [role="option"][data-value="builtin:flat"]');
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent !== name,
      CLEAN,
    );
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const player = await page.textContent(SKIN);
    expect(player).not.toBe(CLEAN);
    expect((await jobNow()).look.skinId).toBe('builtin:clean');

    // The studio shows the project's skin, and its menu changes the project's.
    await toggleStudio(true);
    expect(await page.textContent(SKIN)).toBe(CLEAN);
    await page.click('[data-select="player-skin"] .select__btn');
    await page.click('[data-select="player-skin"] [role="option"][data-value="builtin:flat"]');
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent !== name,
      CLEAN,
      { timeout: 60_000 },
    );
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, () => true);
    await saveShot(page, 'ux2-studio-project-skin');
    expect((await jobNow()).look.skinId).toBe('builtin:flat');

    // One step of the history: undo goes back to the skin the project had.
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent === name,
      CLEAN,
      { timeout: 60_000 },
    );
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, () => true);
    expect((await jobNow()).look.skinId).toBe('builtin:clean');

    // Out of the studio the player has its own choice again.
    await toggleStudio(false);
    expect(await page.textContent(SKIN)).toBe(player);
  });
});

describe('a remount in the studio', () => {
  const status = () => page.evaluate(() => window.__ordTestPreview!.status());

  it('keeps the playhead and the playing preview, at a results card', async () => {
    await toggleStudio(true);
    // Drawn exactly: the studio has put the playhead back where it was and drawn the frame there,
    // which a seek made before that would be taken back by.
    await page.waitForFunction(
      () =>
        window.__ordTestPreview?.status().ready === true && window.__ordTestPreview.status().exact,
    );
    // A frame in the results card (60 fps): the video time is not the player's.
    await page.evaluate(() => window.__ordTestPreview!.seekFrame(1260));
    await page.evaluate(() => window.__ordTestPreview!.play());
    await page.waitForFunction(() => window.__ordTestPreview!.status().playing === true);
    await page.click('[data-select="player-skin"] .select__btn');
    await page.click('[data-select="player-skin"] [role="option"][data-value="builtin:flat"]');
    await page.waitForFunction(
      () =>
        window.__ordTestPreview?.status().ready === true &&
        document.querySelector('.playback[data-state="ready"]') !== null,
      undefined,
      { timeout: 60_000 },
    );
    const after = await status();
    expect(after.time).toBeGreaterThanOrEqual(20_900);
    expect(after.playing || after.time > 27_000).toBe(true);
    // Undo reloads again, and the playhead is still there.
    await page.evaluate(() => window.__ordTestPreview!.pause());
    await page.evaluate(() => window.__ordTestPreview!.seekFrame(1260));
    await page.evaluate(() => window.__ordTestPreview!.play());
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent === name,
      CLEAN,
      { timeout: 60_000 },
    );
    await page.waitForFunction(
      () =>
        window.__ordTestPreview?.status().ready === true &&
        document.querySelector('.playback[data-state="ready"]') !== null,
      undefined,
      { timeout: 60_000 },
    );
    expect((await status()).time).toBeGreaterThanOrEqual(20_900);
  });
});

describe('a project whose skin is gone', () => {
  it('plays with the default skin once the studio opens, says so, and exports', async () => {
    await page.evaluate(() => window.__ordTestPreview?.pause());
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.skinId = 'imported:Gone';
      },
    );
    // The warning is shown as the studio opens, before the playback is loaded again.
    await page.waitForFunction(
      () => document.body.textContent?.includes('not in the library') === true,
      undefined,
      { timeout: 30_000 },
    );
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent === name,
      CLEAN,
      { timeout: 60_000 },
    );
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect((await jobNow()).look.skinId).toBe('builtin:clean');
  });
});
