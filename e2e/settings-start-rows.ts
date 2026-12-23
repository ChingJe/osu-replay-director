// Helpers of the end-to-end tests that use the first rows of Settings › Playback: the layout
// preset new projects start from, and the switch that follows an applied layout preset.
import type { Page } from 'playwright';

/** The row that lists the layout preset new projects start from. */
export const START_ROW = '[data-setting="start-layout-preset"]';
/** The row that lists the layout preset new vertical versions start from. */
export const VERTICAL_START_ROW = '[data-setting="start-vertical-layout-preset"]';
/** The row of the switch that follows an applied layout preset, and the switch in it. */
export const FOLLOW_ROW = '[data-setting="follow-applied-layout-preset"]';
export const FOLLOW_SWITCH = `${FOLLOW_ROW} [data-switch="follow-applied-layout-preset"]`;

/** Opens `category` of the settings from the screen that is shown (the library or the player). */
export async function openSettings(page: Page, category: string): Promise<void> {
  if (!(await page.$('.settings'))) {
    const player = await page.isVisible('.playback');
    await page.click(player ? '#player-settings-button' : '#settings-button');
  }
  await page.waitForSelector('.settings');
  await page.click(`[data-category="${category}"]`);
  await page.waitForSelector(`.settings__page[data-category="${category}"]`);
}

export async function closeSettings(page: Page): Promise<void> {
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
}

/** What the list of `row` shows as the layout preset projects start from. */
export const shownStart = (page: Page, row = START_ROW): Promise<string | null> =>
  page.textContent(`${row} .select__btn .val`);

/**
 * Chooses `value` (an option's id: `default`, `builtin:…` or `layoutPreset:<id>`) in the list of
 * `row`; the settings must be open on Playback.
 */
export async function chooseStart(page: Page, value: string, row = START_ROW): Promise<void> {
  // The user's layout presets are read when the category opens; the list is final once they are.
  if (value.startsWith('layoutPreset:')) {
    await page.waitForSelector(`${row} [role="option"][data-value="${value}"]`, {
      state: 'attached',
    });
  }
  await page.click(`${row} .select__btn`);
  await page.click(`${row} [role="option"][data-value="${value}"]`);
}

/** Has new projects start from `value` (see `chooseStart`), then goes back to where the test was. */
export async function startNewProjectsFrom(page: Page, value: string): Promise<void> {
  await openSettings(page, 'playback');
  await chooseStart(page, value);
  await closeSettings(page);
}
