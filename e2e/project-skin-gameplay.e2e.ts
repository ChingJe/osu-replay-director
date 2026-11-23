// End-to-end check of the Project inspector's "Skin & gameplay" section on a synthetic map with
// an intro to skip, played by Auto: the skin row follows the top bar's Skin menu, the cursor size
// and the switches are named steps of the history that reach the export job, Skip intro moves
// where the gameplay starts, and Reset brings the section back to Settings › Playback's values.
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osuFile } from '../test-support/osu-file.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio, playerJob } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

/** A map whose first object is at 9 s, so that there is an intro to skip. */
const OSU = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0, StackLeniency: undefined },
  metadata: {
    Title: 'Synthetic Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'Auto Test',
  },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 9 },
  events: [],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,9000,5,0,0:0:0:0:',
    '220,140,10000,1,2,0:0:0:0:',
    '340,100,11000,1,0,0:0:0:0:',
  ],
});

const SECTION = '[data-studio="skin-section"]';
const RESET = '[data-studio="skin-reset"]';
const TOP_SKIN = '[data-select="player-skin"] .val';
const CLEAN = 'Clean (built-in)';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched, OSU);
  await page.waitForSelector(SECTION);
});

afterAll(async () => {
  await launched?.close();
});

/** The job the export dialog queues for the studio as it is. */
async function jobNow(): Promise<ExportJob> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return playerJob(page);
}

/** Waits until the playback is loaded again after a change of the look. */
async function reloaded(): Promise<void> {
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, () => true);
}

const undo = async (): Promise<void> => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+KeyZ');
};

/** Waits until the Undo button's tip names the step an undo would take back. */
async function undoNames(step: string): Promise<void> {
  await page.waitForFunction(
    (name) =>
      document.querySelector('[data-studio="undo"]')?.getAttribute('data-tip') === `Undo: ${name}`,
    step,
    { timeout: 10_000 },
  );
}

const playStart = (job: ExportJob): number => {
  const clip = job.timeline.video
    .flatMap((track) => track.clips)
    .find((c) => c.kind === 'playfield');
  if (clip === undefined || clip.kind !== 'playfield') throw new Error('no gameplay clip');
  return clip.inPoint;
};

describe('the section', () => {
  it('is the first of the Project panel, with the controls of Settings and no background dim', async () => {
    expect(await page.textContent('.studio-insp__kind')).toBe('Project');
    const first = await page.locator('[data-studio="inspector"] .studio-sec').first().textContent();
    expect(first).toBe('Skin & gameplay');
    expect(await page.getAttribute(SECTION, 'data-tip')).toBe(
      'Settings › Playback holds the defaults for new projects.',
    );
    for (const name of [
      'project-automaticCursorSize',
      'project-hideHit300',
      'project-skipIntro',
      'project-ignoreBeatmapSkin',
      'project-ignoreBeatmapColours',
      'project-ignoreBeatmapHitsounds',
    ]) {
      expect(await page.locator(`[data-switch="${name}"]`).count(), name).toBe(1);
    }
    expect(await page.locator('[data-setting-slider="project-cursor-size"]').count()).toBe(1);
    expect(await page.textContent('[data-studio="inspector"]')).not.toMatch(/dim/i);
    expect(await page.isDisabled(RESET)).toBe(true);
    await saveShot(page, 'ux9-project-inspector', { stable: ['[data-studio="inspector"]'] });
  });
});

describe('the skin row', () => {
  it('follows the top bar’s Skin menu and is one named step', async () => {
    expect(await page.textContent(TOP_SKIN)).toBe(CLEAN);
    await page.click('[data-select="project-skin"] .select__btn');
    await page.click('[data-select="project-skin"] [role="option"][data-value="builtin:flat"]');
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent !== name,
      CLEAN,
      { timeout: 60_000 },
    );
    await reloaded();
    expect((await jobNow()).look.skinId).toBe('builtin:flat');
    expect(await page.textContent('[data-select="project-skin"] .val')).not.toBe(CLEAN);
    expect(await page.isEnabled(RESET)).toBe(true);
    await undo();
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="player-skin"] .val')?.textContent === name,
      CLEAN,
      { timeout: 60_000 },
    );
    await reloaded();
    expect(await page.textContent('[data-select="project-skin"] .val')).toBe(CLEAN);
    expect((await jobNow()).look.skinId).toBe('builtin:clean');
    // The top bar changes the row too.
    await page.click('[data-select="player-skin"] .select__btn');
    await page.click('[data-select="player-skin"] [role="option"][data-value="builtin:flat"]');
    await page.waitForFunction(
      (name) => document.querySelector('[data-select="project-skin"] .val')?.textContent !== name,
      CLEAN,
      { timeout: 60_000 },
    );
    await reloaded();
    await undo();
    await reloaded();
  });
});

describe('the cursor size and the switches', () => {
  it('make one step each, reach the export job, and undo puts them back', async () => {
    const slider = page.locator('[data-setting-slider="project-cursor-size"]');
    await slider.fill('1.5');
    await reloaded();
    expect((await jobNow()).look.gameplay.cursorSize).toBe(1.5);
    await page.click('[data-switch="project-hideHit300"]');
    await reloaded();
    expect((await jobNow()).look.gameplay.hideHit300).toBe(false);
    await page.click('[data-switch="project-ignoreBeatmapHitsounds"]');
    await reloaded();
    const job = await jobNow();
    expect(job.look.gameplay).toMatchObject({ cursorSize: 1.5, ignoreBeatmapHitsounds: true });
    expect(job.look.gameplay).not.toHaveProperty('backgroundDim');
    await saveShot(page, 'ux9-project-inspector-edited', { stable: ['[data-studio="inspector"]'] });
    for (let step = 0; step < 3; step++) {
      await undo();
      await reloaded();
    }
    const back = (await jobNow()).look.gameplay;
    expect(back).toMatchObject({
      cursorSize: 1,
      hideHit300: true,
      ignoreBeatmapHitsounds: false,
    });
    expect(await page.inputValue('[data-setting-slider="project-cursor-size"]')).toBe('1');
  });
});

describe('Skip intro', () => {
  it('moves where the gameplay starts', async () => {
    const on = await jobNow();
    expect(on.look.gameplay.skipIntro).toBe(true);
    await page.click('[data-switch="project-skipIntro"]');
    await reloaded();
    const off = await jobNow();
    expect(off.look.gameplay.skipIntro).toBe(false);
    await undoNames('Skip intro');
    expect(playStart(off)).toBeLessThan(playStart(on));
    // One step that keeps the history: undo gives back the switch and where the gameplay starts.
    await undo();
    await reloaded();
    const back = await jobNow();
    expect(back.look.gameplay.skipIntro).toBe(true);
    expect(playStart(back)).toBe(playStart(on));
  });
});

describe('the settings and the reset', () => {
  const CURSOR = '[data-setting-slider="project-cursor-size"]';

  it('do not change an open project, and the reset goes to the settings’ values in one step', async () => {
    await page.locator(CURSOR).fill('1.5');
    await reloaded();
    // Out of the studio (E), then out of the player (Esc).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    // Another cursor size in the settings: the project keeps its own.
    await page.click('#settings-button');
    await page.click('[data-category="playback"]');
    await page.waitForSelector('[data-setting-slider="cursor-size"]');
    await page.$eval('[data-setting-slider="cursor-size"]', (input) => {
      (input as HTMLInputElement).value = '0.8';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await saveShot(page, 'ux9-settings-playback', { stable: ['.settings__page'] });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('KeyE');
    await page.waitForSelector(SECTION);
    expect(await page.inputValue(CURSOR)).toBe('1.5');
    expect(await page.isEnabled(RESET)).toBe(true);

    await page.click(RESET);
    await reloaded();
    expect(await page.inputValue(CURSOR)).toBe('0.8');
    expect(await page.isDisabled(RESET)).toBe(true);
    expect((await jobNow()).look.gameplay.cursorSize).toBe(0.8);
    await undoNames('Reset skin & gameplay');
    await undo();
    await reloaded();
    expect(await page.inputValue(CURSOR)).toBe('1.5');
  });
});
