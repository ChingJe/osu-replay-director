// End-to-end check of the Theme section of the thumbnail's Properties, on a synthetic map played by
// Auto: the thumbnail has a theme of its own (a new one is the Arc theme), shown under the style's name (the section is folded
// to a heading and opens like the studio's: the user's choice is shared); a change of it is one step of
// the thumbnail's history and changes nothing of the video; the accent is the same value as the
// canvas's `Accent`; an edited item goes back to the theme it started from; Based on takes a whole
// built-in theme; rows the built-in style does not draw from are greyed out, with their tip.
// Screenshots go to test-results/e2e.
import { BUILTIN_THEMES } from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import { savedThemes } from './theme-section.ts';
import { openThumbnailStudio } from './thumbnail-setup.ts';

let launched: LaunchedApp;
let page: Page;

const PANEL = '.thumb-insp';
const FOLD = `${PANEL} [data-studio="fold-theme"]`;
const row = (item: string): string => `${PANEL} [data-prop="theme:${item}"]`;
const PINK = '#ff5fa2';

/** The thumbnail of the saved project. */
const thumbnailOf = (saved: { project: Record<string, unknown> }): ThumbnailDesign =>
  saved.project.thumbnail as unknown as ThumbnailDesign;

/** Waits until the saved thumbnail satisfies `check`, and returns it. */
async function savedWhen(check: (design: ThumbnailDesign) => boolean): Promise<ThumbnailDesign> {
  return thumbnailOf(await savedProjectWhen(page, (saved) => check(thumbnailOf(saved))));
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openThumbnailStudio(launched);
  await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
  await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
  await page.waitForSelector(FOLD);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the Theme section of the thumbnail', () => {
  it('is under the style, folded to the name of the theme and the accent’s swatch, and opens to its rows', async () => {
    if ((await page.getAttribute(FOLD, 'aria-expanded')) === 'true') await page.click(FOLD);
    await page.waitForSelector(`${FOLD}[aria-expanded="false"]`);
    expect(await page.textContent(`${PANEL} [data-studio="theme-name"]`)).toBe('Arc');
    expect(await page.getAttribute(FOLD, 'aria-label')).toBe('Theme, based on Arc');
    await saveShot(page, 'theme-section-thumbnail-folded');
    await page.click(FOLD);
    await page.waitForSelector(`${FOLD}[aria-expanded="true"]`);
    await page.waitForSelector(row('text'));
    await saveShot(page, 'theme-section-thumbnail-open');
  });

  it('greys out the rows the built-in style does not draw from, and keeps their values', async () => {
    const off = page.locator(`${PANEL} .studio-row--theme-off`).first();
    expect(await off.count()).toBe(1);
    expect(await off.getAttribute('data-tip')).toBe('This thumbnail’s style does not use it.');
    expect(await page.getAttribute(row('accent'), 'class')).not.toContain('studio-row--theme-off');
    await off.hover();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[role="tooltip"]')].some(
        (node) => node.textContent === 'This thumbnail’s style does not use it.',
      ),
    );
    await saveShot(page, 'theme-section-thumbnail-greyed');
  });

  it('changes the accent as the canvas’s Accent does, as one step, and nothing of the video', async () => {
    const video = await savedThemes(page);
    const field = `${row('accent')} [data-field="theme-accent"]`;
    await page.fill(field, PINK);
    await page.press(field, 'Enter');
    const changed = await savedWhen((design) => design.theme.accent === PINK);
    expect(changed.theme.baseId).toBe('arc');
    expect(await page.inputValue('[data-thumb="accent"]')).toBe(PINK);
    expect(await savedThemes(page)).toEqual(video);
    // The canvas's Accent is the same value: setting it shows in the section.
    await page.locator('[data-thumb="accent"]').fill('#336699');
    await savedWhen((design) => design.theme.accent === '#336699');
    await page.waitForFunction(
      (selector) =>
        (document.querySelector(selector) as HTMLInputElement | null)?.value === '#336699',
      `${row('accent')} [data-field="theme-accent"]`,
    );
    // One undo takes back the canvas's change, the next the field's.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.click('[data-thumb="undo"]');
    await savedWhen((design) => design.theme.accent === PINK);
    await page.click('[data-thumb="undo"]');
    await savedWhen((design) => design.theme.accent === BUILTIN_THEMES.arc.accent);
  });

  it('puts an edited item back to the theme it started from, and Based on takes a whole built-in theme', async () => {
    // The built-in style draws the accent from the theme: that row is the one to edit.
    const field = `${row('accent')} [data-field="theme-accent"]`;
    await page.fill(field, '#ffe08a');
    await page.press(field, 'Enter');
    await savedWhen((design) => design.theme.accent === '#ffe08a');
    await page.hover(row('accent'));
    await page.click(`${row('accent')} .studio-theme__back`);
    const back = await savedWhen((design) => design.theme.accent === BUILTIN_THEMES.arc.accent);
    expect(back.theme).toEqual(BUILTIN_THEMES.arc);
    await page.click(`${row('base')} .select__btn`);
    await page.click(`${row('base')} [role="option"][data-value="block"]`);
    const block = await savedWhen((design) => design.theme.baseId === 'block');
    expect(block.theme).toEqual(BUILTIN_THEMES.block);
    // The video's clips did not change.
    for (const theme of Object.values(await savedThemes(page))) {
      expect(theme.baseId).not.toBe('block');
    }
  });
});
