// End-to-end check of the first tutorial: every step can be done as its card says, in a wide and a
// narrow window and by either way, and Back gives the step before as it began.
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { practise, reloaded } from './practising.ts';
import { cardShown, onStep, pressAnew } from './tutorial-card.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

afterEach(async () => {
  const { practising } = await invoke(page, 'practice.state', {});
  if (practising) await leaveBy('[data-action="practice-leave"]');
});

async function leaveBy(button: string): Promise<void> {
  const navigated = page.waitForEvent('framenavigated');
  await page.click(button);
  await navigated;
  await reloaded(page);
}

/** How many of the tabs beside `Layouts` the card covers. */
function overTabs(): Promise<number> {
  return page.evaluate(() => {
    const card = document.querySelector('.tour-card')!.getBoundingClientRect();
    const tabs = document.querySelector('[role="tab"][data-tab="layouts"]')!.parentElement!;
    return [...tabs.children].filter((tab) => {
      const { left, top, right, bottom } = tab.getBoundingClientRect();
      return left < card.right && right > card.left && top < card.bottom && bottom > card.top;
    }).length;
  });
}

/** Presses `Edit video`; gives how many frames still said so when it was another button. */
async function toTheStudio(): Promise<number> {
  const stale = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let frames = 0;
        const look = (): void => {
          const card = document.querySelector<HTMLElement>('.tour-card')!;
          if (card.textContent.includes('Layouts')) {
            resolve(frames);
            return;
          }
          const button = document.querySelector('[data-player="studio"]');
          const here = button?.textContent === 'Edit video';
          if (card.checkVisibility() && !here) frames++;
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );
  await page.click('[data-player="studio"]');
  return stale;
}

async function fromTheStudioToTheEnd(): Promise<void> {
  await onStep(page, 4, 'Press Layouts.');
  expect(await overTabs()).toBe(0);
  await page.click('[role="tab"][data-tab="layouts"]');
  await onStep(page, 4, 'Pick a layout.');
  await page.locator('[data-layout-preset]').nth(2).click();
  await onStep(page, 5, 'Press Play (or Space) to watch.');
  await page.click('[data-player="play"]');
  await onStep(page, 6, 'Press Export…, top right.');
  await page.click('#export-video-button');
  await onStep(page, 7, 'The defaults are fine. Press Export.');
  await page.click('#export-start');
  await page.waitForSelector('.tour-card [data-action="tour-done"]');
  expect((await invoke(page, 'export.queue', {})).items).toEqual([]);
  expect(await cardShown(page)).toMatchObject({
    text: expect.stringContaining('no video was made'),
    outside: false,
    overPicture: false,
    rings: 0,
  });
}

describe.each([
  [1920, 1080],
  [1000, 800],
])('the first video at %i × %i', (width, height) => {
  it('from a beatmap, through the player', async () => {
    await page.setViewportSize({ width, height });
    await practise(page, 'first');
    await onStep(page, 1, 'Pick a beatmap.', 2);
    await page.locator('#beatmap-sets [data-set-id]').first().click();
    await onStep(page, 2, 'Press Play next to the replay.', 2);
    await page.click('#detail [data-action="play-replay"]');
    await onStep(page, 3, 'Press Edit video');
    expect(await toTheStudio()).toBe(0);
    await fromTheStudioToTheEnd();
    await leaveBy('.tour-card [data-action="tour-done"]');
    expect(await page.locator('.tour-card').count()).toBe(0);
  }, 180_000);

  it('from a replay, straight to the studio', async () => {
    await page.setViewportSize({ width, height });
    await practise(page, 'first');
    await page.click('[role="tab"][data-tab="replays"]');
    await onStep(page, 1, 'Pick a replay.', 2);
    await page.locator('#replay-table [data-replay]').nth(1).click();
    await onStep(page, 2, 'Press Play to open this replay.', 2);
    await page.click('#replay-panel [data-action="open-replay-in-studio"]');
    await fromTheStudioToTheEnd();
  }, 180_000);
});

it('goes back to each step as it began', async () => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await practise(page, 'first');
  const layout = (): Promise<string | null> =>
    page.evaluate(
      () =>
        (window.__ordTestProject!()!.project as { layoutPresetId: string | null }).layoutPresetId,
    );
  const chosen = (): Promise<string | null> =>
    page.evaluate(
      () =>
        document.querySelector<HTMLElement>('#beatmap-sets [aria-selected="true"]')?.dataset
          .setId ?? null,
    );
  await page.locator('#beatmap-sets [data-set-id]').nth(1).click();
  await onStep(page, 2, 'Press Play', 2);
  const second = await chosen();
  await page.click('#detail [data-action="play-replay"]');
  await onStep(page, 3, 'Press Edit video');
  await page.click('[data-player="studio"]');
  await onStep(page, 4, 'Press Layouts.');
  await page.click('[role="tab"][data-tab="layouts"]');
  await page.click('[data-layout-preset="builtin:arc"]');
  await onStep(page, 5, 'Press Play (or Space) to watch.');
  const applied = await page.evaluate(() => window.__ordTestProject!()!.project);
  await page.click('[data-player="play"]');
  await onStep(page, 6, 'Press Export…');
  await page.click('#export-video-button');
  await onStep(page, 7, 'Press Export.');

  await pressAnew(page, 'tour-back');
  await onStep(page, 6, 'Press Export…');
  expect(await layout()).toBe('builtin:arc');
  await pressAnew(page, 'tour-back');
  await onStep(page, 5, 'Press Play (or Space) to watch.');
  const anew = await page.evaluate(() => window.__ordTestProject!()!.project);
  expect(anew).toEqual(applied);
  await pressAnew(page, 'tour-back');
  await onStep(page, 4, 'Press Layouts.');
  expect(await layout()).toBeNull();
  await pressAnew(page, 'tour-back');
  await onStep(page, 3, 'Press Edit video');
  await pressAnew(page, 'tour-back');
  await onStep(page, 2, 'Press Play', 2);
  expect(await chosen()).toBe(second);
  await pressAnew(page, 'tour-back');
  await onStep(page, 1, 'Pick a beatmap.', 2);
  expect(await page.locator('.tour-card [data-action="tour-back"]').count()).toBe(0);
}, 240_000);

it('can be done with the keyboard alone', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const focused = (selector: string): Promise<boolean> =>
    page.evaluate((wanted) => document.activeElement!.matches(wanted), selector);
  const tabTo = async (selector: string): Promise<void> => {
    for (let i = 0; i < 60 && !(await focused(selector)); i++) await page.keyboard.press('Tab');
    expect(await focused(selector), selector).toBe(true);
  };
  const press = async (selector: string): Promise<void> => {
    await page.waitForFunction((wanted) => document.activeElement!.matches(wanted), selector);
    await page.keyboard.press('Enter');
  };
  await practise(page, 'first');
  await onStep(page, 1, 'Pick a beatmap.', 2);
  await tabTo('#beatmap-sets');
  await page.keyboard.press('ArrowDown');
  await onStep(page, 2, 'Press Play', 2);
  await press('#detail [data-action="play-replay"]');
  await press('[data-player="studio"]');
  await press('[role="tab"][data-tab="layouts"]');
  await onStep(page, 4, 'Pick a layout.');
  await tabTo('[data-layout-preset]');
  await page.keyboard.press('Enter');
  await press('[data-player="play"]');
  await press('#export-video-button');
  await press('#export-start');
  const navigated = page.waitForEvent('framenavigated');
  await press('.tour-card [data-action="tour-done"]');
  await navigated;
  await reloaded(page);
}, 180_000);

it('says where the step is when the user went elsewhere, and takes them back', async () => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await practise(page, 'first');
  await page.locator('#beatmap-sets [data-set-id]').first().click();
  await page.click('#detail [data-action="play-replay"]');
  await onStep(page, 3, 'Press Edit video');
  await page.click('.playback-top .playback-title');
  await page.waitForSelector('.tour-ring.is-flashing');
  await page.keyboard.press('Escape');
  await onStep(page, 3, 'This step is on the playback screen.', 0);
  await pressAnew(page, 'tour-return');
  await onStep(page, 3, 'Press Edit video');
}, 120_000);
