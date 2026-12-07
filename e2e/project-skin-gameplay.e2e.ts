// End-to-end check of the "Skin & gameplay" section of a playfield clip's Inspector, of the game
// sound clip's Ignore beatmap hitsounds row and of the project's Skip intro, on a synthetic map
// with an intro to skip, played by Auto: every change is one named step of the history that
// reaches the clip and the export job; with several playfield clips selected a row whose clips
// differ says Mixed and writes to each; the settings do not change an open project.
import type { ExportJob } from '@ord/core';
import { playfieldClipsOf } from '@ord/core/edit';
import { gameSoundClips } from '../test-support/game-sound-clips.ts';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osuFile } from '../test-support/osu-file.ts';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { saveShot } from './shots.ts';
import { clickClip, openAutoStudio, playerJob } from './studio-elements.ts';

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

const SKIN = '[data-select="clip-skin"]';
const CURSOR = '[data-setting-slider="clip-cursor-size"]';
const SWITCHES = [
  'clip-automaticCursorSize',
  'clip-hideHit300',
  'clip-ignoreBeatmapSkin',
  'clip-ignoreBeatmapColours',
];

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched, OSU);
});

afterAll(async () => {
  await launched?.close();
});

/** The time line of the project the studio has open now. */
async function liveTimeline(): Promise<EditTimeline> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  return (live!.project as { timeline: EditTimeline }).timeline;
}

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

/** Waits until the Undo button's tip starts with `step`: the step an undo would take back. */
async function undoNames(step: string): Promise<void> {
  await page.waitForFunction(
    (name) =>
      document.querySelector('[data-studio="undo"]')?.getAttribute('data-tip')?.startsWith(name) ===
      true,
    `Undo: ${step}`,
    { timeout: 10_000 },
  );
}

const playStart = (job: ExportJob): number => playfieldClipsOf(job.timeline)[0]!.inPoint;

/** Applies `edit` to the open studio as a user's control does; fails when it is refused. */
async function applyToStudio(edit: unknown): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), edit);
  if (refused !== null) throw new Error(`The edit was refused: ${refused}`);
}

describe('the project panel', () => {
  it('keeps Skip intro, and has no skin or gameplay rows any more', async () => {
    expect(await page.textContent('.studio-insp__kind')).toBe('Project');
    expect(await page.locator('[data-switch="project-skipIntro"]').count()).toBe(1);
    expect(await page.locator('[data-studio="skin-section"]').count()).toBe(0);
    expect(await page.locator(CURSOR).count()).toBe(0);
    expect(await page.locator('[data-select="project-skin"]').count()).toBe(0);
    const sections = await page.locator('[data-studio="inspector"] .studio-sec').allTextContents();
    expect(sections).not.toContain('Skin & gameplay');
  });
});

describe('the section of a playfield clip', () => {
  it('has the skin, the cursor size and the switches, and no background dim', async () => {
    const [clip] = playfieldClipsOf(await liveTimeline());
    await clickClip(page, clip!.id);
    const sections = await page.locator('[data-studio="inspector"] .studio-sec').allTextContents();
    expect(sections).toContain('Skin & gameplay');
    for (const name of SWITCHES) {
      expect(await page.locator(`[data-switch="${name}"]`).count(), name).toBe(1);
    }
    expect(await page.locator(`${SKIN} .val`).textContent()).toBe('Clean (built-in)');
    expect(await page.locator(CURSOR).count()).toBe(1);
    expect(await page.textContent('[data-studio="inspector"]')).not.toMatch(/dim/i);
    // The look is the settings' so far: the reset has nothing to do.
    expect(await page.isDisabled('[data-studio="skin-reset"]')).toBe(true);
    await saveShot(page, 'clip-skin-inspector', { stable: ['[data-studio="inspector"]'] });
  });

  it('changes the skin as one named step that reaches the clip and the job', async () => {
    await page.click(`${SKIN} .select__btn`);
    await page.click(`${SKIN} [role="option"][data-value="builtin:flat"]`);
    await undoNames('Change skin of');
    await reloaded();
    expect(playfieldClipsOf(await liveTimeline())[0]!.look.skinId).toBe('builtin:flat');
    expect(playfieldClipsOf((await jobNow()).timeline)[0]!.look.skinId).toBe('builtin:flat');
    await undo();
    await reloaded();
    expect(playfieldClipsOf(await liveTimeline())[0]!.look.skinId).toBe('builtin:clean');
  });

  it('makes one step of each of the cursor size and the switches, and undo puts them back', async () => {
    await page.locator(CURSOR).fill('1.5');
    await undoNames('Cursor size of');
    await reloaded();
    await page.click('[data-switch="clip-hideHit300"]');
    await undoNames('Show 300s of');
    await reloaded();
    await page.click('[data-switch="clip-ignoreBeatmapColours"]');
    await undoNames('Ignore beatmap colours of');
    await reloaded();
    const job = await jobNow();
    const look = playfieldClipsOf(job.timeline)[0]!.look;
    expect(look).toMatchObject({
      cursorSize: 1.5,
      hideHit300: false,
      ignoreBeatmapColours: true,
    });
    expect(look).not.toHaveProperty('backgroundDim');
    await saveShot(page, 'clip-skin-inspector-edited', { stable: ['[data-studio="inspector"]'] });
    for (let step = 0; step < 3; step++) {
      await undo();
      await reloaded();
    }
    expect(playfieldClipsOf(await liveTimeline())[0]!.look).toMatchObject({
      cursorSize: 1,
      hideHit300: true,
      ignoreBeatmapColours: false,
    });
  });
});

describe('the reset of the section', () => {
  const RESET = '[data-studio="skin-reset"]';

  it('puts the selected clip back to the settings’ values in one step, undo takes it back', async () => {
    await page.locator(CURSOR).fill('1.5');
    await undoNames('Cursor size of');
    await page.click('[data-switch="clip-ignoreBeatmapColours"]');
    await undoNames('Ignore beatmap colours of');
    await reloaded();
    expect(await page.isEnabled(RESET)).toBe(true);
    await page.click(RESET);
    await undoNames('Skin & gameplay of');
    await reloaded();
    expect(playfieldClipsOf(await liveTimeline())[0]!.look).toMatchObject({
      skinId: 'builtin:clean',
      cursorSize: 1,
      ignoreBeatmapColours: false,
    });
    expect(await page.isDisabled(RESET)).toBe(true);
    await undo();
    await reloaded();
    expect(playfieldClipsOf(await liveTimeline())[0]!.look).toMatchObject({
      cursorSize: 1.5,
      ignoreBeatmapColours: true,
    });
    // Back as it was for the tests after: one step at a time (a second key press while the
    // first step loads the playback again would be lost).
    await undo();
    await reloaded();
    await undo();
    await reloaded();
    expect(playfieldClipsOf(await liveTimeline())[0]!.look.cursorSize).toBe(1);
  });
});

describe('Ignore beatmap hitsounds', () => {
  it('is a row of the game sound clip, one step that reaches the job', async () => {
    const [sound] = gameSoundClips(await liveTimeline());
    await clickClip(page, sound!.id);
    await waitForInspector(page);
    expect(await page.locator('[data-switch="clip-ignoreBeatmapHitsounds"]').count()).toBe(1);
    expect(sound!.ignoreBeatmapHitsounds).toBe(false);
    await page.click('[data-switch="clip-ignoreBeatmapHitsounds"]');
    await undoNames('Ignore beatmap hitsounds of');
    expect(gameSoundClips(await liveTimeline())[0]!.ignoreBeatmapHitsounds).toBe(true);
    expect(gameSoundClips((await jobNow()).timeline)[0]!.ignoreBeatmapHitsounds).toBe(true);
    await undo();
    await reloaded();
    expect(gameSoundClips(await liveTimeline())[0]!.ignoreBeatmapHitsounds).toBe(false);
  });
});

describe('Skip intro', () => {
  it('stays the project’s and moves where the gameplay starts', async () => {
    await page.keyboard.press('Escape');
    await waitForInspector(page, 'project');
    const on = await jobNow();
    expect(on.source.skipIntro).toBe(true);
    await page.click('[data-switch="project-skipIntro"]');
    await reloaded();
    const off = await jobNow();
    expect(off.source.skipIntro).toBe(false);
    await undoNames('Skip intro');
    expect(playStart(off)).toBeLessThan(playStart(on));
    await undo();
    await reloaded();
    const back = await jobNow();
    expect(back.source.skipIntro).toBe(true);
    expect(playStart(back)).toBe(playStart(on));
  });
});

describe('several playfield clips selected', () => {
  it('say Mixed where the clips differ, and a change is written to each', async () => {
    const [whole] = playfieldClipsOf(await liveTimeline());
    const middle = whole!.start + 4000;
    await applyToStudio({ op: 'split', clips: [whole!.id], at: middle, alone: false });
    const [first, second] = playfieldClipsOf(await liveTimeline());
    await applyToStudio({
      op: 'setPlayfieldLook',
      clips: [second!.id],
      patch: { skinId: 'builtin:flat', cursorSize: 1.5 },
    });
    await clickClip(page, first!.id);
    await page
      .locator(`[data-clip="${second!.id}"]`)
      .first()
      .click({ modifiers: ['Control'] });
    await waitForInspector(page, [first!.id, second!.id]);

    expect(await page.locator(`${SKIN} .val`).textContent()).toBe('Mixed');
    // The clips are selected with the game sound clips linked to them, so the one Skin row of the
    // selection (which writes every clip with a skin) stands for the playfield section's own.
    expect(await page.locator('[data-prop="skin"]').getAttribute('data-mixed')).toBe('true');
    expect(await page.locator('[data-prop="playfield:skinId"]').count()).toBe(0);
    expect(await page.locator('[data-prop="playfield:cursorSize"] output').textContent()).toBe(
      'Mixed',
    );
    // The clips share the other rows, so those are not Mixed.
    expect(
      await page.locator('[data-prop="playfield:hideHit300"]').getAttribute('data-mixed'),
    ).toBe(null);
    await saveShot(page, 'clip-skin-inspector-mixed', { stable: ['[data-studio="inspector"]'] });

    // One value for both, as one step.
    await page.locator(CURSOR).fill('0.75');
    await undoNames('Cursor size of 2 clips');
    const sizes = playfieldClipsOf(await liveTimeline()).map((clip) => clip.look.cursorSize);
    expect(sizes).toEqual([0.75, 0.75]);
    // The skins still differ: one edit changed only the field it names.
    expect(playfieldClipsOf(await liveTimeline()).map((clip) => clip.look.skinId)).toEqual([
      'builtin:clean',
      'builtin:flat',
    ]);
    await undo();
    expect(playfieldClipsOf(await liveTimeline()).map((clip) => clip.look.cursorSize)).toEqual([
      1, 1.5,
    ]);
  });
});

describe('the settings', () => {
  it('do not change the skin or the cursor size of an open project', async () => {
    const [clip] = playfieldClipsOf(await liveTimeline());
    await clickClip(page, clip!.id);
    await page.locator(CURSOR).fill('1.25');
    await reloaded();
    // Out of the studio (E), then out of the player (Esc).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    // Another cursor size in the settings: the clips keep their own.
    await page.click('#settings-button');
    await page.click('[data-category="playback"]');
    await page.waitForSelector('[data-setting-slider="cursor-size"]');
    await page.$eval('[data-setting-slider="cursor-size"]', (input) => {
      (input as HTMLInputElement).value = '0.8';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await saveShot(page, 'clip-skin-settings-playback', { stable: ['.settings__page'] });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const sizes = playfieldClipsOf(await liveTimeline()).map((entry) => entry.look.cursorSize);
    expect(sizes).toContain(1.25);
    expect(sizes).not.toContain(0.8);
  });
});
