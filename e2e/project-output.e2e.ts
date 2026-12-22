// End-to-end check that the exported video is the project: the player's Hide UI (H) is a view
// toggle that never reaches a job and has no button or key in the studio; the eye of a video track
// is its output switch (one control, no preview-only state) and reaches the job; and the skin is
// the playfield clip's own: the Skin menu of the top bar is the same in the player and the studio,
// writes every gameplay clip as one step of the project and leaves Settings alone.
import type { ExportJob } from '@ord/core';
import { elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';
import { chooseClipSkin as chooseSkinInRow } from './inspector.ts';
import { clickClip, openAutoStudio, playerJob } from './studio-elements.ts';
import { effectivePrefs, savedProject, savedProjectWhen } from './saved.ts';
import { waitForPlayback } from './player.ts';
import { openStudioWith } from './preview-setup.ts';

let launched: LaunchedApp;
let page: Page;

const MENU = '[data-select="player-skin"]';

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
    const elementClips = elementClipsOf(job.timeline).filter((clip) => !clip.disabled);
    expect(elementClips.length).toBeGreaterThan(1);
    expect(elementClips.map((clip) => clip.type)).toContain('pp');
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

/** The skins of the playfield clips of the job (a project made with the player's skin: all the same). */
const skinsOf = (job: ExportJob): string[] =>
  playfieldClipsOf(job.timeline).map((clip) => clip.look.skinId);

/** The skins of the playfield clips of the project the studio has saved. */
const savedSkins = async (): Promise<string[]> =>
  playfieldClipsOf((await savedProject(page)).project.timeline).map((clip) => clip.look.skinId);

/** Chooses `skinId` in the Skin row of the playfield clip's Inspector (one step of the history). */
async function chooseClipSkin(skinId: string): Promise<void> {
  const [clip] = playfieldClipsOf((await savedProject(page)).project.timeline);
  await clickClip(page, clip!.id);
  await chooseSkinInRow(page, skinId);
  await savedProjectWhen(page, (saved) =>
    playfieldClipsOf(saved.project.timeline).every((entry) => entry.look.skinId === skinId),
  );
}

/** Chooses `skinId` in the Skin menu of the top bar and waits for the playback it loads again. */
async function chooseMenuSkin(skinId: string): Promise<void> {
  await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
  await page.click(`${MENU} .select__btn`);
  await page.click(`${MENU} [role="option"][data-value="${skinId}"]`);
  await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
    timeout: 60_000,
  });
}

describe('the skin of a playfield clip', () => {
  it('is chosen in the same Skin menu of the top bar in the studio and in the player', async () => {
    expect(await page.isVisible(MENU)).toBe(true);
    expect(await page.textContent(`${MENU} .val`)).toBe('Clean (built-in)');
    await toggleStudio(false);
    expect(await page.isVisible(MENU)).toBe(true);
    expect(await page.textContent(`${MENU} .val`)).toBe('Clean (built-in)');
    await toggleStudio(true);
  });

  it('is written to the clips by the player’s menu, not to Settings, and undo is in the studio', async () => {
    const settingsSkin = (await effectivePrefs(page)).skinId;
    expect(await savedSkins()).toEqual(['builtin:clean']);
    await toggleStudio(false);
    await chooseMenuSkin('builtin:flat');
    expect(skinsOf(await jobNow())).toEqual(['builtin:flat']);
    expect((await effectivePrefs(page)).skinId).toBe(settingsSkin);

    // The project has it in the studio, as one step of the history.
    await toggleStudio(true);
    await savedProjectWhen(page, (saved) =>
      playfieldClipsOf(saved.project.timeline).every((clip) => clip.look.skinId === 'builtin:flat'),
    );
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.$eval('.playback', (node) => node.setAttribute('data-old', ''));
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (saved) =>
      playfieldClipsOf(saved.project.timeline).every(
        (clip) => clip.look.skinId === 'builtin:clean',
      ),
    );
    await page.waitForSelector('.playback:not([data-old])[data-state="ready"]', {
      timeout: 60_000,
    });
    expect(skinsOf(await jobNow())).toEqual(['builtin:clean']);
    expect((await effectivePrefs(page)).skinId).toBe(settingsSkin);
  });

  it('is written by the studio’s menu as one step too, and the Inspector writes the same', async () => {
    await chooseMenuSkin('builtin:flat');
    expect(await savedSkins()).toEqual(['builtin:flat']);
    expect(skinsOf(await jobNow())).toEqual(['builtin:flat']);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (saved) =>
      playfieldClipsOf(saved.project.timeline).every(
        (clip) => clip.look.skinId === 'builtin:clean',
      ),
    );
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, () => true);

    // The clip's own Skin row changes the clip's, and so the job's.
    await chooseClipSkin('builtin:flat');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, () => true);
    await saveShot(page, 'ux2-studio-clip-skin');
    expect(skinsOf(await jobNow())).toEqual(['builtin:flat']);
    expect(await page.textContent(`${MENU} .val`)).toBe('Flat (built-in)');
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (saved) =>
      playfieldClipsOf(saved.project.timeline).every(
        (clip) => clip.look.skinId === 'builtin:clean',
      ),
    );
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, () => true);
    expect(skinsOf(await jobNow())).toEqual(['builtin:clean']);
  });
});

describe('a remount in the studio', () => {
  const status = () => page.evaluate(() => window.__ordTestPreview!.status());

  it('keeps the playhead and the playing preview, at a results card', async () => {
    await page.waitForFunction(() => window.__ordTestPreview?.status().ready === true);
    // A frame in the results card (60 fps): the video time is not the player's.
    await page.evaluate(() => window.__ordTestPreview!.seekFrame(1260));
    await page.evaluate(() => window.__ordTestPreview!.play());
    await page.waitForFunction(() => window.__ordTestPreview!.status().playing === true);
    await chooseClipSkin('builtin:flat');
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
    await savedProjectWhen(page, (saved) =>
      playfieldClipsOf(saved.project.timeline).every(
        (clip) => clip.look.skinId === 'builtin:clean',
      ),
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
        for (const clip of playfieldClipsOf(project.timeline)) clip.look.skinId = 'imported:Gone';
      },
    );
    // The warning is shown as the studio opens, before the playback is loaded again.
    await page.waitForFunction(
      () => document.body.textContent?.includes('no longer in the library') === true,
      undefined,
      { timeout: 30_000 },
    );
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(skinsOf(await jobNow())).toEqual(['builtin:clean']);
  });
});
