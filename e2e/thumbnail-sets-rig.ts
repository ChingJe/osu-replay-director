// What the end-to-end checks of the four set thumbnails (Arc, Block, Hairline, Arcade) share:
// choosing a style, typing a value into the Data tab, and exporting the thumbnail as a PNG.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import type { LaunchedApp } from './launch.ts';
import { nextFrames } from './layout.ts';

export const SET_STYLES = ['arc', 'block', 'hairline', 'arcade'] as const;
export type SetStyle = (typeof SET_STYLES)[number];

/** The tile of a built-in thumbnail style in the style picker. */
export const setTile = (style: SetStyle): string =>
  `[data-thumb="styles"] [data-style="builtin:thumbnail.${style}"]`;

/** Opens the thumbnail workspace of the studio and waits for its canvas and data. */
export async function openThumbnailWorkspace(page: Page, dataStrip: string): Promise<void> {
  await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
  await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
  await page.waitForFunction(
    (text) => document.querySelector('[data-thumb="data-strip"]')?.textContent?.includes(text),
    dataStrip,
  );
}

/** Chooses the style and waits until the picker shows it chosen and the canvas has drawn it. */
export async function chooseSet(page: Page, style: SetStyle): Promise<void> {
  await page.click(setTile(style));
  await page.waitForSelector(`${setTile(style)}[aria-pressed="true"]`);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await nextFrames(page);
}

/** The accent each set's own theme has: what the thumbnail shows when the project uses that theme. */
export const SET_ACCENTS: Readonly<Record<SetStyle, string>> = {
  arc: '#4aa3df',
  block: '#ffd200',
  hairline: '#ff4f1f',
  arcade: '#c6f432',
};

/** Sets the thumbnail's accent colour (the one the styles' accent option follows). */
export async function setAccent(page: Page, colour: string): Promise<void> {
  await page.fill('[data-thumb="accent"]', colour);
  await nextFrames(page);
}

/** Types `value` for the token in the Data tab; null takes the source's value again. */
export async function typeToken(page: Page, token: string, value: string | null): Promise<void> {
  await page.click('.thumb-insp [data-tab="data"]');
  if (value === null) {
    await page.check(`[data-thumb-from-source="${token}"]`);
    return;
  }
  await page.uncheck(`[data-thumb-from-source="${token}"]`);
  await page.fill(`[data-thumb-manual="${token}"]`, value);
  await page.press(`[data-thumb-manual="${token}"]`, 'Tab');
  await nextFrames(page);
}

/** Exports the thumbnail to `file` (the save dialog answered) and returns the PNG's bytes. */
export async function exportThumbnail(launched: LaunchedApp, file: string): Promise<Buffer> {
  const { page } = launched;
  await launched.app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: target,
    })) as unknown as typeof dialog.showSaveDialog;
  }, file);
  await page.click('[data-thumb="export"]');
  await page.waitForSelector(`.toast >> text=/Saved ${path.basename(file).replace('.', '\\.')}/`);
  return readFile(file);
}
