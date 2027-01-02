// End-to-end check of the tutorial of the timeline: every step can be done as its card says, in a
// wide and a narrow window, a cut of one track only is not taken for one of all, and Back gives the
// step before with its project.
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { settledBox, stillBox } from './layout.ts';
import { practise } from './practising.ts';
import { onStepOf, pressAnew } from './tutorial-card.ts';
import { leaveTutorial, studioProject } from './tutorial-studio.ts';

const PLAYFIELD = '[data-clip][data-kind="playfield"]';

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
  onStepOf('Timeline editing', 9, page, step, text);

/** Where the whole play is on the timeline. */
async function playBox(): Promise<{ left: number; right: number; y: number }> {
  const first = await stillBox(page.locator(PLAYFIELD).first());
  const last = await stillBox(page.locator(PLAYFIELD).last());
  return { left: first.x, right: last.x + last.width, y: first.y + first.height / 2 };
}

async function clickPlay(share: number, options: { button?: 'right' } = {}): Promise<void> {
  const { left, right, y } = await playBox();
  await page.mouse.click(left + (right - left) * share, y, options);
}

async function cutAll(share: number): Promise<void> {
  await page.keyboard.down('Shift');
  await clickPlay(share);
  await page.keyboard.up('Shift');
}

async function toTheMiddle(): Promise<void> {
  await practise(page, 'timeline');
  await onStep(1, 'Press Razor');
  await page.click('[data-studio="razor-tool"]');
  await onStep(2, 'Hold Shift and click Playfield');
  await cutAll(0.35);
  await onStep(3, 'Hold Shift and click a little further right.');
  await cutAll(0.6);
  await onStep(4, 'Press Select');
  await page.click('[data-studio="select-tool"]');
  await onStep(5, 'Click the middle part');
}

async function rippleDelete(): Promise<void> {
  await clickPlay(0.47);
  await onStep(6, 'Right-click the middle part.');
  await clickPlay(0.47, { button: 'right' });
  await onStep(6, 'Press Ripple delete');
  await page.click('[role="menu"] [data-item="ripple"]');
  await onStep(7, 'Press Ctrl+Z');
}

async function selectTwo(): Promise<void> {
  const { left, right, y } = await playBox();
  await page.mouse.move(left - 20, y);
  await page.mouse.down();
  await page.mouse.move(left + (right - left) * 0.45, y + 4, { steps: 8 });
  await page.mouse.up();
  await onStep(9, 'Drag a bottom corner');
}

async function trimTwo(): Promise<void> {
  const edge = await settledBox(page.locator(`${PLAYFIELD} [data-edge="end"]`).first());
  const [x, y] = [edge.x + edge.width / 2, edge.y + edge.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 20, y, { steps: 6 });
  await page.mouse.up();
}

describe.each([
  [1920, 1080],
  [1000, 800],
])('the timeline editing at %i × %i', (width, height) => {
  it('can be done as the cards say', async () => {
    await page.setViewportSize({ width, height });
    await toTheMiddle();
    await clickPlay(0.1);
    await onStep(5, 'That is another clip.');
    await rippleDelete();
    await page.keyboard.press('Control+z');
    await onStep(8, 'Drag from the empty space');
    await selectTwo();
    await trimTwo();
    await page.waitForSelector('.tour-card [data-action="tour-done"]');
  }, 180_000);
});

it('tells a cut of one track, and a part deleted without closing its gap', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await practise(page, 'timeline');
  await onStep(1, 'Press Razor');
  await page.click('[data-studio="razor-tool"]');
  await onStep(2, 'Hold Shift and click Playfield');
  await clickPlay(0.35);
  await onStep(2, 'That cut one track only.');
  await page.keyboard.press('Control+z');
  await onStep(2, 'Hold Shift and click Playfield');
  await cutAll(0.35);
  await onStep(3, 'Hold Shift');
  await cutAll(0.6);
  await onStep(4, 'Press Select');
  await page.click('[data-studio="select-tool"]');
  await onStep(5, 'Click the middle part');
  await clickPlay(0.47);
  await onStep(6, 'Right-click the middle part.');
  await page.keyboard.press('Delete');
  await onStep(6, 'That left a gap.');
  await page.keyboard.press('Control+z');
  await onStep(6, 'Right-click the middle part.');
}, 180_000);

it('goes back to each step with its project', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await toTheMiddle();
  const cut = await studioProject(page);
  await rippleDelete();
  await page.keyboard.press('Control+z');
  await onStep(8, 'Drag from the empty space');
  await selectTwo();

  const back = async (step: number, text: string): Promise<void> => {
    await pressAnew(page, 'tour-back');
    await onStep(step, text);
  };
  await back(8, 'Drag from the empty space');
  await back(6, 'Right-click the middle part.');
  expect(await studioProject(page)).toEqual(cut);
  await back(5, 'Click the middle part');
  await back(4, 'Press Select');
  await back(3, 'Hold Shift');
  await back(2, 'Hold Shift and click Playfield');
  await back(1, 'Press Razor');
}, 240_000);
