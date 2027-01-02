// End-to-end check of the tutorial of the vertical version: every step can be done as its card
// says, in a wide and a narrow window, and Back gives the step before with its project.
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { practise } from './practising.ts';
import { onStepOf, pressAnew } from './tutorial-card.ts';
import {
  atRuler,
  choosePlatform,
  leaveTutorial,
  pressTool,
  studioProject,
} from './tutorial-studio.ts';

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
  onStepOf('Vertical short', 9, page, step, text);

async function toTheSafeAreas(): Promise<void> {
  await practise(page, 'vertical');
  await onStep(1, 'Press 9:16 at the top');
  await page.click('[data-shape="vertical"]');
  await onStep(2, 'Open Safe areas');
}

describe.each([
  [1920, 1080],
  [1000, 800],
])('the vertical short at %i × %i', (width, height) => {
  it('can be done as the cards say', async () => {
    await page.setViewportSize({ width, height });
    await toTheSafeAreas();
    await choosePlatform(page, () => onStep(3, 'Pick where you will post'));
    await onStep(4, 'Click the ruler where the video should start.');
    await atRuler(page, 0.25);
    await onStep(5, '');
    await pressTool(page, 'start-here', 'Start here');
    await onStep(6, 'Now click the ruler where the video should end.');
    await atRuler(page, 0.4);
    await onStep(7, '');
    await pressTool(page, 'end-here', 'End here');
    await onStep(8, 'Press Export…, top right.');
    await page.click('#export-video-button');
    await onStep(9, 'Press Export.');
    await page.click('#export-start');
    await page.waitForSelector('.tour-card [data-action="tour-done"]');
    expect((await invoke(page, 'export.queue', {})).items).toEqual([]);
  }, 180_000);
});

it('points at the tools a narrow window has in its menu, above the menu', async () => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await toTheSafeAreas();
  await choosePlatform(page, () => onStep(3, 'Pick where you will post'));
  await onStep(4, 'Click the ruler where the video should start.');
  await atRuler(page, 0.25);
  await onStep(5, '');
  await page.setViewportSize({ width: 640, height: 800 });
  await page.waitForSelector('[data-studio="end-here"]', { state: 'hidden' });
  await pressTool(page, 'start-here', 'Start here');
  await page.waitForSelector('.tour-card:has-text("6 / 9")');
}, 120_000);

it('goes back to each step with the project and the areas it had', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await toTheSafeAreas();
  const whole = await studioProject(page);
  await choosePlatform(page, () => onStep(3, 'Pick where you will post'));
  await onStep(4, 'Click the ruler');
  await atRuler(page, 0.25);
  await onStep(5, 'Press Start here');
  await pressTool(page, 'start-here', 'Start here');
  await onStep(6, 'Now click the ruler');
  const started = await studioProject(page);
  await atRuler(page, 0.4);
  await onStep(7, 'Press End here');

  await pressAnew(page, 'tour-back');
  await onStep(6, 'Now click the ruler');
  expect(await studioProject(page)).toEqual(started);
  await pressAnew(page, 'tour-back');
  await onStep(5, 'Press Start here');
  expect(await studioProject(page)).toEqual(whole);
  const areas = '[data-select="platform-areas"]';
  expect(await page.textContent(`${areas} .val`)).toBe('All platforms');
  await pressAnew(page, 'tour-back');
  await onStep(4, 'Click the ruler');
  await pressAnew(page, 'tour-back');
  await onStep(3, 'Open Safe areas again.');
  expect(await page.textContent(`${areas} .val`)).toBe('Off');
  await pressAnew(page, 'tour-back');
  await onStep(2, 'Open Safe areas');
  await pressAnew(page, 'tour-back');
  await onStep(1, 'Press 9:16');
  expect(await page.locator('.tour-card [data-action="tour-back"]').count()).toBe(0);
}, 240_000);
