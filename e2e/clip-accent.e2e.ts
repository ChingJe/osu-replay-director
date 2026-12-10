// End-to-end check of the Theme accent row of the inspector's Theme section (open) and of the thumbnail's own accent, on a
// synthetic map played by Auto: a card clip shows the accent of its own theme and sets it for that
// clip alone (the monitor draws the card in the new colour, no other clip changes); two cards that
// differ read Mixed and a colour set goes to both; one undo gives both accents back; and the
// thumbnail workspace's Accent changes the thumbnail's theme and nothing the video draws (the
// clips' themes and the monitor's picture are as they were). Screenshots of the inspector go to
// test-results/e2e.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForInspector } from './inspector.ts';
import { savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { setThemeOpen } from './theme-section.ts';
import { selectClipAndShow } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

const ROW = '[data-studio="inspector"] [data-prop="theme:accent"]';
const FIELD = `${ROW} [data-field="theme-accent"]`;
const PINK = '#ff5fa2';
const GREEN = '#00ff00';

/** The accent of every clip that has a theme in the saved project, by clip id. */
function accentsOf(saved: SavedProject): Record<string, string> {
  const timeline = saved.project.timeline as unknown as {
    video: { clips: { id: string; theme?: { accent: string } }[] }[];
  };
  return Object.fromEntries(
    timeline.video
      .flatMap((track) => track.clips)
      .flatMap((clip) => (clip.theme === undefined ? [] : [[clip.id, clip.theme.accent]])),
  );
}

/** Waits until the saved project has accents as `check` says. */
function savedWhen(check: (accents: Record<string, string>) => boolean): Promise<SavedProject> {
  return savedProjectWhen(page, (saved) => check(accentsOf(saved)));
}

/** The monitor's picture hash once it is exact. */
async function monitorHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

/** Types a colour in the text field of the Theme accent row and commits it. */
async function typeAccent(colour: string): Promise<void> {
  await page.fill(FIELD, colour);
  await page.press(FIELD, 'Enter');
}

describe('the Theme accent row of the inspector', () => {
  it('shows the accent of the clip selected and sets it for that clip alone', async () => {
    await selectClipAndShow(page, '[data-clip="player-card"]');
    await setThemeOpen(page, true);
    await page.waitForSelector(ROW);
    expect(await page.inputValue(FIELD)).toBe(CLASSIC_THEME.accent);
    expect(await page.getAttribute(ROW, 'data-mixed')).toBeNull();
    const before = await monitorHash();
    const untouched = accentsOf(await savedWhen(() => true));
    expect(new Set(Object.values(untouched))).toEqual(new Set([CLASSIC_THEME.accent]));
    await typeAccent(PINK);
    const saved = await savedWhen((accents) => accents['player-card'] === PINK);
    // No other clip changed: not the other cards, not an element, not the failure effect.
    expect(accentsOf(saved)).toEqual({ ...untouched, 'player-card': PINK });
    // The look of new cards is not a clip: it keeps its own accent.
    const scenes = saved.project.scenes as unknown as Record<
      string,
      { theme: { accent: string } }[]
    >;
    for (const looks of Object.values(scenes)) {
      for (const look of looks) expect(look.theme.accent).toBe(CLASSIC_THEME.accent);
    }
    // The monitor draws the card in the new colour.
    expect(await monitorHash()).not.toBe(before);
    expect(await page.inputValue(FIELD)).toBe(PINK);
    await saveShot(page, 'clip-accent-single');
  });

  it('reads Mixed for clips that differ, and a colour set goes to every selected clip', async () => {
    await selectClipAndShow(page, '[data-clip="player-card"]');
    // Alt picks the one clip (a click on a card selects what is linked to it too).
    await page.locator('[data-clip="player-card"]').click({ modifiers: ['Alt'] });
    await page.locator('[data-clip="beatmap-card"]').click({ modifiers: ['Control', 'Alt'] });
    await waitForInspector(page);
    await setThemeOpen(page, true);
    await page.waitForSelector(ROW);
    expect(await page.textContent('[data-studio="inspector"]')).toContain('2 items');
    expect(await page.getAttribute(ROW, 'data-mixed')).toBe('true');
    expect(await page.inputValue(FIELD)).toBe('');
    expect(await page.getAttribute(FIELD, 'placeholder')).toBe('Mixed');
    expect(await page.getAttribute(ROW, 'data-tip')).toBe(
      'The selected clips differ: setting a value sets it for all of them',
    );
    await saveShot(page, 'clip-accent-mixed');
    const before = accentsOf(await savedWhen(() => true));
    await typeAccent(GREEN);
    const saved = await savedWhen(
      (accents) => accents['player-card'] === GREEN && accents['beatmap-card'] === GREEN,
    );
    expect(accentsOf(saved)).toEqual({ ...before, 'player-card': GREEN, 'beatmap-card': GREEN });
    // Both are the same now: the row shows the colour.
    await page.waitForSelector(`${ROW}:not([data-mixed])`);
    expect(await page.inputValue(FIELD)).toBe(GREEN);
  });

  it('is one step of the history that gives both accents back', async () => {
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen(
      (accents) =>
        accents['player-card'] === PINK && accents['beatmap-card'] === CLASSIC_THEME.accent,
    );
    expect(accentsOf(undone)['results']).toBe(CLASSIC_THEME.accent);
  });
});

describe('the accent of the thumbnail', () => {
  it('is its own: setting it changes the thumbnail’s theme and nothing the video draws', async () => {
    await selectClipAndShow(page, '[data-clip="player-card"]');
    const video = await monitorHash();
    const before = accentsOf(await savedWhen(() => true));
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await page.fill('[data-thumb="accent"]', '#336699');
    const saved = await savedProjectWhen(
      page,
      (now) =>
        (now.project.thumbnail as unknown as { theme: { accent: string } }).theme.accent ===
        '#336699',
    );
    // The clips and the looks of new cards kept the accents they had.
    expect(accentsOf(saved)).toEqual(before);
    const scenes = saved.project.scenes as unknown as Record<
      string,
      { theme: { accent: string } }[]
    >;
    for (const looks of Object.values(scenes)) {
      for (const look of looks) expect(look.theme.accent).toBe(CLASSIC_THEME.accent);
    }
    expect(await page.textContent('.thumb-head')).not.toContain('shared with the video');
    // Back in the video, the monitor draws what it drew.
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('.playback[data-workspace="video"]');
    expect(await monitorHash()).toBe(video);
  });
});
