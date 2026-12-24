// Helpers of the end-to-end tests of the inspector's Theme section: opening and folding it, the
// selectors of its rows, the name of the step the Undo button would take back, and the themes of the
// clips of the project as the page keeps it.
import type { ComponentTheme } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { waitForInspector } from './inspector.ts';
import { savedProject } from './saved.ts';

export const INSPECTOR = '[data-studio="inspector"]';
export const FOLD = `${INSPECTOR} [data-studio="fold-theme"]`;
export const HEADING_SWATCH = `${INSPECTOR} [data-studio="theme-swatch"] input`;
export const HEADING_RESET = `${INSPECTOR} [data-studio="theme-reset"]`;
export const OUTLINE_FOLD = `${INSPECTOR} [data-studio="fold-textOutline"]`;
export const SHADOW_FOLD = `${INSPECTOR} [data-studio="fold-textShadow"]`;

/** The row of the item `item` (`text`, `fonts.numbers`…) of the open section. */
export const row = (item: string): string => `${INSPECTOR} [data-prop="theme:${item}"]`;

/** Makes what the arrow `arrow` folds open (or folded) when it is not so already. */
async function setOpen(page: Page, arrow: string, open: boolean): Promise<void> {
  await waitForInspector(page);
  await page.waitForSelector(arrow);
  const now = (await page.getAttribute(arrow, 'aria-expanded')) === 'true';
  if (now !== open) await page.click(arrow);
  await page.waitForSelector(`${arrow}[aria-expanded="${open}"]`);
  await waitForInspector(page);
}

export const setThemeOpen = (page: Page, open: boolean): Promise<void> => setOpen(page, FOLD, open);

/** The groups of letters under `Text outline` of the open section. */
export const setOutlineOpen = (page: Page, open: boolean): Promise<void> =>
  setOpen(page, OUTLINE_FOLD, open);

/** The rows behind `Text shadow` of the open section. */
export const setShadowOpen = (page: Page, open: boolean): Promise<void> =>
  setOpen(page, SHADOW_FOLD, open);

/** Types `colour` into the text field of the colour row `item` and commits it. */
export async function typeColour(page: Page, item: string, colour: string): Promise<void> {
  const field = `${row(item)} [data-field="theme-${item}"]`;
  await page.fill(field, colour);
  await page.press(field, 'Enter');
}

/** Chooses the option `value` of the select named `name` (`data-select`) in the inspector. */
export async function chooseOption(page: Page, name: string, value: string): Promise<void> {
  await page.click(`${INSPECTOR} [data-select="${name}"] .select__btn`);
  await page.click(`${INSPECTOR} [data-select="${name}"] [role="option"][data-value="${value}"]`);
  await waitForInspector(page);
}

/** Waits until the Undo button's tip starts with `step`. */
export async function undoNames(page: Page, step: string): Promise<void> {
  await page.waitForFunction(
    (name) =>
      document.querySelector('[data-studio="undo"]')?.getAttribute('data-tip')?.startsWith(name) ===
      true,
    `Undo: ${step}`,
    { timeout: 10_000 },
  );
}

/** Takes the focus off a field (the studio's keys do not act in a field), then presses Ctrl+Z. */
export async function undo(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+KeyZ');
}

/** The themes of the clips of the time line, by clip id. */
function themesOf(timeline: EditTimeline): Record<string, ComponentTheme> {
  const themes: Record<string, ComponentTheme> = {};
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' || clip.kind === 'scene' || clip.kind === 'fail') {
        themes[clip.id] = clip.theme;
      }
    }
  }
  return themes;
}

/** The themes of the clips in the project the page keeps. */
export async function savedThemes(page: Page): Promise<Record<string, ComponentTheme>> {
  return themesOf((await savedProject(page)).project.timeline);
}

/** The width of the inspector, set as the user's drag of its border would (px). */
export async function setInspectorWidth(page: Page, width: number): Promise<void> {
  // The panel is dragged by its border, as a user does (a style variable is put back by the layout).
  const panel = page.locator('[data-studio="inspector"]');
  const widthNow = async () => Math.round((await panel.boundingBox())!.width);
  if (Math.abs((await widthNow()) - width) > 1) {
    const box = (await page.locator('[data-border="inspector"]').boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - (width - (await widthNow())), y, { steps: 6 });
    await page.mouse.up();
  }
  await waitForInspector(page);
  const got = await widthNow();
  if (Math.abs(got - width) > 1) throw new Error(`the inspector is ${got} px wide, not ${width}`);
}
