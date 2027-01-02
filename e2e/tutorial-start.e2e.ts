// End-to-end check of where the tutorials start and what is kept of them: the card of a first
// start, the settings' list, going on after leaving, and the user's files after a kill.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterEach, expect, it } from 'vitest';
import { SETTINGS_FORMAT } from '../packages/core/src/index.ts';
import { snapshotTree } from '../test-support/stable-install.ts';
import { killApp } from './close-app.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { reloaded } from './practising.ts';
import { onStep, onStepOf } from './tutorial-card.ts';
import { atRuler, choosePlatform, studioProject } from './tutorial-studio.ts';

interface StudioStart {
  place: { studio: { project: unknown } };
}

const OFFER = '.tour-offer';
const ROW = '[data-tutorial="first"]';

let launched: LaunchedApp;
let page: Page;

function use(next: LaunchedApp): void {
  launched = next;
  page = next.page;
}

afterEach(async () => {
  expect(launched.consoleErrors).toEqual([]);
  await launched.close();
});

/** Does `press` and waits for the page that loads for it. */
async function loading(press: () => Promise<void>): Promise<void> {
  // Once a practice has ended its files are gone, and its page may still ask for one until it loads anew.
  launched.ignoreConsole = (message) => message.text().includes('404 (Not Found)');
  const navigated = page.waitForEvent('framenavigated');
  await press();
  await navigated;
  launched.ignoreConsole = null;
  await reloaded(page);
}

const click = (selector: string) => loading(() => page.click(selector));

async function listShown(): Promise<void> {
  await page.waitForSelector('#beatmap-sets[data-state="ready"]', { state: 'attached' });
}

async function openTutorials(): Promise<void> {
  await page.click('#settings-button');
  await page.click('[data-category="tutorials"]');
}

const status = (row = ROW): Promise<string | null> =>
  page.textContent(`${row} [data-field="status"]`);

/** What the application keeps for the user, by file, without the times. */
async function usersFiles(): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const folder of ['library', 'videos', 'cache/osu-api']) {
    const tree = await snapshotTree(path.join(launched.tempDir, folder)).catch(() => ({}));
    for (const [name, entry] of Object.entries(tree)) {
      files[`${folder}/${name}`] = String(entry).split(' ').at(-1)!;
    }
  }
  for (const name of ['machine-settings', 'app-settings', 'export-queue', 'dialog-folders']) {
    const file = path.join(launched.tempDir, 'user-data', `${name}.json`);
    files[name] = await readFile(file, 'utf8').catch(() => 'absent');
  }
  return files;
}

it('offers the first tutorial at a first start, until that is answered', async () => {
  use(await launchApp(undefined, undefined, [], { firstStart: true }));
  await page.waitForSelector(OFFER);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  const covered = await page.evaluate((selector) => {
    const card = document.querySelector(selector)!.getBoundingClientRect();
    return [...document.querySelectorAll('.library-body > :first-child > *')]
      .filter((column) => column.checkVisibility())
      .map((column) => column.getBoundingClientRect())
      .filter(({ right, bottom }) => right > card.left && bottom > card.top).length;
  }, OFFER);
  expect(covered).toBe(0);

  use(await launched.restart());
  await page.click(`${OFFER} [data-action="tour-offer-decline"]`);
  await page.waitForSelector('.toast >> text=Tutorials are in Settings › Tutorials.');
  expect(await page.locator(OFFER).count()).toBe(0);

  use(await launched.restart());
  await listShown();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  expect(await page.locator(OFFER).count()).toBe(0);
}, 180_000);

it('gives the welcome the whole page, and its four ways to start room beside the card', async () => {
  use(await launchApp(undefined, undefined, [], { firstStart: true }));
  await page.waitForSelector(OFFER);
  for (const theme of ['a', 'b', 'c']) {
    for (const width of [1280, 1000]) {
      await page.setViewportSize({ width, height: 800 });
      const seen = await page.evaluate(
        ([value, offer]) => {
          document.documentElement.dataset.theme = value;
          const card = document.querySelector(offer!)!;
          const ways = [...document.querySelectorAll('#onboarding [data-card]')];
          return {
            rest: innerWidth - document.querySelector('.list-col')!.getBoundingClientRect().width,
            pressed: ways.map((way) => {
              way.scrollIntoView({ block: 'nearest' });
              const { left, right, top, bottom } = way.getBoundingClientRect();
              const ends = [
                [left + 8, top + 8],
                [right - 8, bottom - 8],
              ] as const;
              return ends.every(([x, y]) => {
                const at = document.elementFromPoint(x, y);
                return at !== null && way.contains(at) && !card.contains(at);
              });
            }),
          };
        },
        [theme, OFFER],
      );
      expect(seen.rest, `${theme} ${width}`).toBeLessThan(40);
      expect(seen.pressed, `${theme} ${width}`).toEqual([true, true, true, true]);
    }
  }
}, 120_000);

it.each([
  [
    'settings',
    'user-data/machine-settings.json',
    JSON.stringify({
      format: SETTINGS_FORMAT,
      version: 1,
      kind: 'machine',
      settings: { volume: { master: 40 } },
    }),
  ],
  ['a library alone', 'library/replays/index.json', '[]'],
])(
  'offers nothing to who has %s of an earlier version',
  async (_what, file, text) => {
    use(
      await launchApp(
        async ({ tempDir }) => {
          await mkdir(path.dirname(path.join(tempDir, file)), { recursive: true });
          await writeFile(path.join(tempDir, file), text);
        },
        undefined,
        [],
        { firstStart: true },
      ),
    );
    await listShown();
    const { machine } = await invoke(page, 'settings.read', {});
    expect(machine?.tutorials).toBeUndefined();
    expect(await page.locator(OFFER).count()).toBe(0);
  },
  120_000,
);

it('goes on where it was left, from the notice and from the settings, and is done at the end', async () => {
  use(await launchApp(undefined, undefined, [], { firstStart: true }));
  await click(`${OFFER} [data-action="tour-offer-start"]`);
  await onStep(page, 1, 'Pick a beatmap.', 2);
  await page.locator('#beatmap-sets [data-set-id]').nth(1).click();
  await onStep(page, 2, 'Press Play', 2);
  await page.click('#detail [data-action="play-replay"]');
  await onStep(page, 3, 'Press Edit video');
  await click('[data-action="practice-leave"]');
  await page.waitForSelector('.toast >> text=Tutorial stopped.');
  expect(await page.locator(OFFER).count()).toBe(0);
  await click('[data-toast-action="resume"]');
  await onStep(page, 3, 'Press Edit video');
  await page.click('[data-player="studio"]');
  await onStep(page, 4, 'Press Layouts.');
  await page.click('[role="tab"][data-tab="layouts"]');
  await page.click('[data-layout-preset="builtin:arc"]');
  await onStep(page, 5, 'Press Play (or Space) to watch.');
  await click('[data-action="practice-leave"]');

  use(await launched.restart());
  await openTutorials();
  expect(await status()).toBe('Stopped at step 5');
  await click(`${ROW} [data-action="tutorial-continue"]`);
  await onStep(page, 5, 'Press Play (or Space) to watch.');
  await page.click('[data-player="play"]');
  await page.click('#export-video-button');
  await onStep(page, 7, 'Press Export.');
  await page.click('#export-start');
  await click('.tour-card [data-action="tour-list"]');
  await page.waitForSelector(ROW);
  expect(await status()).toBe('Done');
  expect(await page.locator('.toast').count()).toBe(0);
  await page.click(`${ROW} [data-action="tutorial-steps"]`);
  expect(await page.locator(`${ROW} li`).count()).toBe(7);
  await page.click(`${ROW} [data-action="tutorial-steps"]`);

  await click(`${ROW} [data-action="tutorial-start"]`);
  await onStep(page, 1, 'Pick a beatmap.', 2);
  await click('[data-action="practice-leave"]');
  await openTutorials();
  expect(await status()).toBe('Done');
}, 240_000);

it('changes nothing of the user’s but how far the tutorial is, also when it is killed', async () => {
  use(
    await launchApp(async ({ tempDir }) => {
      await mkdir(path.join(tempDir, 'videos'), { recursive: true });
      await writeFile(path.join(tempDir, 'videos', 'mine.mp4'), 'a video');
    }),
  );
  await listShown();
  const before = await usersFiles();
  expect(before['videos/mine.mp4']).toBeDefined();
  const toTheStudio = async (): Promise<void> => {
    await openTutorials();
    await click(`${ROW} [data-action="tutorial-start"]`);
    await page.locator('#beatmap-sets [data-set-id]').first().click();
    await page.click('#detail [data-action="play-replay"]');
    await page.click('[data-player="studio"]');
    await page.click('[role="tab"][data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:arc"]');
    await onStep(page, 5, 'Press Play (or Space) to watch.');
  };
  await toTheStudio();
  await killApp(launched.app);
  use(await launched.restart());
  await listShown();
  expect(await usersFiles()).toEqual(before);

  await toTheStudio();
  await click('[data-action="practice-leave"]');
  await page.evaluate(() => window.__ordTestFlush!());
  const { 'machine-settings': kept, ...after } = await usersFiles();
  const { 'machine-settings': empty, ...rest } = before;
  expect(after).toEqual(rest);
  const { settings } = JSON.parse(kept!) as { settings: Record<string, unknown> };
  expect(Object.keys(settings)).toEqual(['tutorials']);
  expect(JSON.parse(empty!)).toMatchObject({ settings: {} });
}, 240_000);

it('goes on in the studio with the project it was left with, or starts anew when that cannot be read', async () => {
  const row = '[data-tutorial="vertical"]';
  const at = (step: number, text: string): Promise<void> =>
    onStepOf('Vertical short', 9, page, step, text);
  use(await launchApp());
  await openTutorials();
  await click(`${row} [data-action="tutorial-start"]`);
  await at(1, 'Press 9:16');
  await page.click('[data-shape="vertical"]');
  await at(2, 'Open Safe areas');
  await choosePlatform(page, () => at(3, 'Pick where you will post'));
  await at(4, 'Click the ruler');
  const left = await studioProject(page);
  await click('[data-action="practice-leave"]');

  use(await launched.restart());
  await openTutorials();
  expect(await status(row)).toBe('Stopped at step 4');
  await click(`${row} [data-action="tutorial-continue"]`);
  await at(4, 'Click the ruler');
  expect(await studioProject(page)).toEqual(left);
  expect(await page.locator('.tour-card [data-action="tour-back"]').count()).toBe(0);
  await atRuler(page, 0.25);
  await at(5, '');
  await loading(() => page.click('.tour-card [data-action="tour-back"]'));
  await at(4, 'Click the ruler');
  await click('[data-action="practice-leave"]');

  const settings = path.join(launched.tempDir, 'user-data', 'machine-settings.json');
  const damaged = launched.restart(async () => {
    const stored = JSON.parse(await readFile(settings, 'utf8')) as {
      settings: { tutorials: { tours: { vertical: { starts: string[] } } } };
    };
    const { vertical } = stored.settings.tutorials.tours;
    const start = JSON.parse(vertical.starts[0]!) as StudioStart;
    start.place.studio.project = { timeline: 'of another kind' };
    vertical.starts = [JSON.stringify(start)];
    await writeFile(settings, JSON.stringify(stored));
  });
  use(await damaged);
  await openTutorials();
  await click(`${row} [data-action="tutorial-continue"]`);
  await at(1, 'Press 9:16');
  expect(await page.locator('.toast').count()).toBe(0);
}, 240_000);
