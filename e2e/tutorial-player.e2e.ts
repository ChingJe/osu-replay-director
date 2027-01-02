// End-to-end check of the tutorial of the player's information: every step can be done as its card
// says, in a wide and a narrow window, a file window closed without a choice does not end it, and
// Back gives the step before with its project.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames, stillBox } from './layout.ts';
import { practise } from './practising.ts';
import { saveShot } from './shots.ts';
import { onStepOf, pressAnew } from './tutorial-card.ts';
import { leaveTutorial, studioProject } from './tutorial-studio.ts';

const PICTURES = path.resolve('packages/builtin-skin/samples/pictures');
const FRAME = '[data-studio="player-frame-avatar"]';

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

const onStep = (step: number, text: string, rings = 1): Promise<void> =>
  onStepOf('Player info', 9, page, step, text, rings);

/** Holds the system's window open until the function it gives answers it; that one gives the folder it began in. */
async function holdFileWindow(): Promise<(files: string[]) => Promise<string | undefined>> {
  await launched.app.evaluate(({ dialog }) => {
    const held = globalThis as { __window?: { from?: string; answer(files: string[]): void } };
    dialog.showOpenDialog = ((_parent: unknown, options?: { defaultPath?: string }) =>
      new Promise((resolve) => {
        held.__window = {
          ...(options?.defaultPath === undefined ? {} : { from: options.defaultPath }),
          answer: (filePaths) => resolve({ canceled: filePaths.length === 0, filePaths }),
        };
      })) as unknown as typeof dialog.showOpenDialog;
  });
  return (files) =>
    launched.app.evaluate((_electron, chosen) => {
      const { __window: held } = globalThis as unknown as {
        __window: { from?: string; answer(files: string[]): void };
      };
      held.answer(chosen);
      return held.from;
    }, files);
}

async function fillIn(): Promise<void> {
  await practise(page, 'player');
  await onStep(1, 'Click the player card');
  await page.click('[data-clip="player-card"]');
  await onStep(2, 'Press the pointer');
  await page.click('[data-studio="player-select"]');
  await onStep(3, 'Press the person');
  await page.click('[data-studio="player-fill"]');
  await onStep(4, 'Pick Sample Player.');
  await page.click('[data-list="player-fill"] [data-player]');
  await onStep(5, 'Type another name');
}

async function typeName(): Promise<void> {
  const field = page.locator('[data-prop="player:name"] input, input[data-prop="player:name"]');
  await field.fill('Another Name');
  await field.press('Enter');
  await onStep(6, 'Press Choose…');
}

async function choosePicture(answer: (files: string[]) => Promise<unknown>): Promise<void> {
  await page.click('[data-asset-pick="avatar"]');
  await onStep(7, 'In the window that opened');
  await answer([path.join(PICTURES, 'Mountains.png')]);
  await onStep(8, 'Drag the picture');
}

async function dragPicture(): Promise<void> {
  // The panel is drawn again once more shortly after the picture was added, which would end a drag.
  await page.evaluate(async (frame) => {
    let shown: Element | null = null;
    for (let still = 0; still < 40; still++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const now = document.querySelector<HTMLImageElement>(`${frame} img`);
      if (now === null || now !== shown || now.naturalWidth === 0) still = 0;
      shown = now;
    }
  }, FRAME);
  const box = await stillBox(page.locator(FRAME));
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 10, y, { steps: 4 });
  await page.mouse.up();
  await onStep(9, 'Turn the mouse wheel');
}

describe.each([
  [1920, 1080],
  [1000, 800],
])('the player information at %i × %i', (width, height) => {
  it('can be changed as the cards say', async () => {
    await page.setViewportSize({ width, height });
    const answer = await holdFileWindow();
    await fillIn();
    await typeName();
    await page.click('[data-asset-pick="avatar"]');
    await onStep(7, 'In the window that opened');
    expect(path.resolve((await answer([]))!)).toBe(PICTURES);
    await onStep(7, 'Press Choose…');
    await choosePicture(answer);
    await dragPicture();
    await page.hover(FRAME);
    await page.mouse.wheel(0, -300);
    await page.waitForSelector('.tour-card [data-action="tour-done"]');
  }, 180_000);
});

/** How much of the height of the row of the name is seen in its panel, 0–1. */
const nameSeen = (): Promise<number> =>
  page.evaluate(() => {
    const row = document.querySelector('[data-prop="player:name"]')!.getBoundingClientRect();
    const panel = document.querySelector('[data-studio="inspector"]')!.getBoundingClientRect();
    const seen = Math.min(row.bottom, panel.bottom) - Math.max(row.top, panel.top);
    return Math.max(0, seen) / row.height;
  });

it('brings what a step points at back into view until the user scrolls', async () => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await fillIn();
  // Over a second into the step, as the panel does when it is drawn again on a slow computer.
  await nextFrames(page, 90);
  await page.evaluate(() => {
    const body = document.querySelector('[data-studio="inspector"]')!;
    body.scrollTop = 0;
  });
  await nextFrames(page, 90);
  expect(await nameSeen()).toBeGreaterThan(0.95);
  await onStep(5, 'Type another name');
  await saveShot(page, 'tutorial-player-name-1280x720');

  const panel = await stillBox(page.locator('[data-studio="inspector"]'));
  await page.mouse.move(panel.x + panel.width / 2, panel.y + panel.height / 2);
  await page.mouse.wheel(0, -3000);
  await onStep(5, 'What this step needs is out of sight.', 0);
  await nextFrames(page, 90);
  expect(await nameSeen()).toBe(0);
}, 120_000);

it('goes back to each step with its project', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const answer = await holdFileWindow();
  await fillIn();
  const filled = await studioProject(page);
  await typeName();
  const named = await studioProject(page);
  await choosePicture(answer);
  const pictured = await studioProject(page);
  await dragPicture();

  const back = async (step: number, text: string): Promise<void> => {
    await pressAnew(page, 'tour-back');
    await onStep(step, text);
  };
  await back(8, 'Drag the picture');
  expect(await studioProject(page)).toEqual(pictured);
  await back(7, 'Press Choose…');
  expect(await studioProject(page)).toEqual(named);
  await back(6, 'Press Choose…');
  await back(5, 'Type another name');
  expect(await studioProject(page)).toEqual(filled);
  await back(4, 'Press the person');
  await back(3, 'Press the person');
  await back(2, 'Press the pointer');
  await back(1, 'Click the player card');
}, 240_000);
