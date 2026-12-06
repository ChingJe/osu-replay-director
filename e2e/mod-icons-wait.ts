// What the end-to-end tests of the mod icons wait on before they read the preview's pixels. Each
// condition is one that cannot hold before the thing it stands for has happened: the `Mod icons`
// row says what the chosen skin has once its files are read (`data-icons`), the inspector shows
// the project once nothing is selected, and the preview is exact only after the frame that
// followed the last edit has drawn it.
import type { Page } from 'playwright';
import { waitForPreview } from './preview-rig.ts';

const INSPECTOR = '[data-studio="inspector"]';
const ROW = `${INSPECTOR} [data-prop="modIcons"]`;

/**
 * Waits until the `Mod icons` row of the selected clip says its choice has `mark`: `text` (no
 * skin), `some` or `none` (the skin's icons are read). A clip must be selected.
 */
export async function waitForModIcons(page: Page, mark: 'text' | 'some' | 'none'): Promise<void> {
  await page.waitForSelector(`${ROW}[data-icons="${mark}"]`, { timeout: 60_000 });
}

/**
 * Clears the selection with a click on the black of the stage (a selected clip is drawn on the
 * monitor), and waits until the inspector shows the project, which it does only for no selection.
 */
export async function clearSelection(page: Page): Promise<void> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  await page.mouse.click(stage.x + 6, stage.y + 6);
  await page.waitForFunction((selector) => {
    const body = document.querySelector(selector);
    return (
      body !== null &&
      !body.hasAttribute('data-stale') &&
      body.querySelector('.studio-insp__kind')?.textContent === 'Project'
    );
  }, INSPECTOR);
}

/** Waits until the preview is exact: drawn in full for the project as it is, with no redraw pending. */
export const settle = (page: Page): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);
