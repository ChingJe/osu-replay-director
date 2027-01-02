// End-to-end check of the tutorial of the look: every step can be done as its card says, in a wide
// and a narrow window, and Back gives the step before with its project and its selection.
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { stillBox } from './layout.ts';
import { practise } from './practising.ts';
import { onStepOf, pressAnew } from './tutorial-card.ts';
import { leaveTutorial, studioProject } from './tutorial-studio.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

afterEach(() => leaveTutorial(page));

const onStep = (step: number, text: string): Promise<void> =>
  onStepOf('Change the look', 8, page, step, text);

/** Clicks the picture at the share (`x`, `y`) of it. */
async function clickPicture(x: number, y: number): Promise<void> {
  const box = await stillBox(page.locator('[data-studio="monitor"]'));
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}

async function toTheElement(): Promise<void> {
  await practise(page, 'look');
  await onStep(1, 'Press Layouts.');
  await page.click('[role="tab"][data-tab="layouts"]');
  await onStep(1, 'Pick a layout.');
  await page.click('[data-layout-preset="builtin:arc"]');
  await onStep(2, 'Click one of the numbers or bars');
}

async function changeStyle(): Promise<void> {
  await clickPicture(0.5, 0.945);
  await onStep(3, 'Open Style.');
  await page.click('[data-studio="fold-style"]');
  await onStep(3, 'Pick another style.');
  await page.click('[data-style="builtin:hitError.game"]');
  await onStep(4, 'Drag it');
}

async function dragIt(): Promise<void> {
  const box = await stillBox(page.locator('[data-studio="selection"]'));
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y - 40, { steps: 5 });
  expect(await page.textContent('.tour-card')).toContain('Drag it');
  await page.mouse.up();
  await onStep(5, 'Press Ctrl+A');
}

async function pickAccent(): Promise<void> {
  await page.locator('[data-studio="theme-swatch"] input').fill('#ff66aa');
  await onStep(7, 'Press Save current as layout preset…');
}

describe.each([
  [1920, 1080],
  [1000, 800],
])('the change of the look at %i × %i', (width, height) => {
  it('can be done as the cards say', async () => {
    await page.setViewportSize({ width, height });
    await toTheElement();
    await clickPicture(0.5, 0.5);
    await onStep(2, 'That is not an element.');
    await changeStyle();
    await dragIt();
    await page.keyboard.press('Control+a');
    await onStep(6, 'Click the colour next to Theme');
    await pickAccent();
    await page.click('[data-studio="save-layout-preset"]');
    await onStep(8, 'Give it a name.');
    await page.fill('[data-field="layout-preset-name"]', 'Mine');
    await onStep(8, 'Press Save.');
    await page.click('dialog[open] [data-action="confirm"]');
    await page.waitForSelector('.tour-card [data-action="tour-done"]');
    expect(await invoke(page, 'layoutPresets.list', {})).toMatchObject([
      { layoutPreset: { manifest: { name: 'Mine' } } },
    ]);
  }, 180_000);
});

it('goes back to each step with what was selected', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await toTheElement();
  await changeStyle();
  const styled = await studioProject(page);
  await dragIt();
  const moved = await studioProject(page);
  await page.keyboard.press('Control+a');
  await onStep(6, 'Click the colour');
  await pickAccent();
  await page.click('[data-studio="save-layout-preset"]');
  await onStep(8, 'Give it a name.');

  await pressAnew(page, 'tour-back');
  await onStep(7, 'Press Save current');
  await pressAnew(page, 'tour-back');
  await onStep(6, 'Click the colour');
  expect(await studioProject(page)).toEqual(moved);
  await pressAnew(page, 'tour-back');
  await onStep(5, 'Press Ctrl+A');
  await pressAnew(page, 'tour-back');
  await onStep(4, 'Drag it');
  expect(await studioProject(page)).toEqual(styled);
  await page.waitForSelector('[data-studio="selection"]:not([hidden])');
  await pressAnew(page, 'tour-back');
  await onStep(3, 'Open Style.');
  await pressAnew(page, 'tour-back');
  await onStep(2, 'Click one of the numbers or bars');
  await pressAnew(page, 'tour-back');
  await onStep(1, 'Layouts');
}, 240_000);
