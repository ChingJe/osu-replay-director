// The ways into a comparison of two plays, from the library and from the studio, and what is done
// to one made so: its vertical version, the sides swapped, another opponent and undo.
import { isDeepStrictEqual } from 'node:util';
import type { EditTimeline } from '@ord/core/edit';
import type { Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { SAVES_SHOTS, saveShot } from './shots.ts';
import { importPlays } from './two-plays-library.ts';
import type { ReplayName } from './two-plays-library.ts';
import { hashOf } from './two-plays-project.ts';
import type { PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 600_000;
const DIALOG = '[data-dialog="compare"]';
const HEADER_BUTTON = '.playback-top [data-studio="compare"]';
const WIDE = { width: 1920, height: 1080 } as const;
const NARROW = { width: 1000, height: 800 } as const;
const THEMES = ['a', 'b', 'c'] as const;

let launched: LaunchedApp;
let page: Page;
let plays: Record<ReplayName, PairedPlay>;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize(WIDE);
  plays = await importPlays(launched);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

const localRow = (play: PairedPlay) => page.locator(`#detail [data-replay="${play.replayId}"]`);
const dialogRow = (player: string) =>
  page.locator(`${DIALOG} .replay-row[data-replay]`, { hasText: player });
const secondOf = (timeline: EditTimeline): string | undefined => timeline.others?.[0]?.replay.hash;

async function inLibrary(): Promise<void> {
  if (await page.isVisible('[data-tip^="Back to the"]'))
    await page.click('[data-tip^="Back to the"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"], #project-list');
  await page.click('.tabs [data-tab="beatmaps"]');
  await page.locator('#detail [data-replay]').first().waitFor();
}

async function inStudio(): Promise<void> {
  await page.waitForSelector(DIALOG, { state: 'detached', timeout: 60_000 });
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

async function takeFromDialog(player: string): Promise<void> {
  await dialogRow(player).click();
  await page.click(`${DIALOG} [data-action="compare-take"]`);
  await inStudio();
}

async function inPlayer(play: PairedPlay): Promise<void> {
  await inLibrary();
  await localRow(play).locator('[data-action="play-replay"]').click();
  await page.waitForSelector('.playback:not([data-studio])[data-state="ready"]', {
    timeout: 60_000,
  });
}

async function openOwn(play: PairedPlay): Promise<void> {
  await inPlayer(play);
  await page.click('.studio-toggle');
  await inStudio();
}

async function shots(name: string, what: () => Locator | Page): Promise<void> {
  if (!SAVES_SHOTS) return;
  const before = await page.evaluate(() => document.documentElement.dataset.theme ?? null);
  for (const theme of THEMES) {
    await page.evaluate((to) => {
      document.documentElement.dataset.theme = to;
    }, theme);
    await saveShot(what(), `entry-${name}-${theme}-1920`);
  }
  await page.evaluate((to) => {
    if (to === null) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = to;
  }, before);
  await page.setViewportSize(NARROW);
  await saveShot(what(), `entry-${name}-1000`);
  await page.setViewportSize(WIDE);
}

describe('the entries', () => {
  it(
    'make a comparison from the menu of a replay, which a right-click opens too',
    async () => {
      await inLibrary();
      await localRow(plays.stable).locator('[data-action="replay-menu"]').click();
      const item = page.locator('.menu [data-item="compare"]');
      expect(await item.textContent()).toContain('Compare with…');
      await shots('replay-menu', () => page);
      await page.keyboard.press('Escape');
      await localRow(plays.stable).click({ button: 'right' });
      await item.click();
      await page.waitForSelector(`${DIALOG} .replay-row[data-replay]`);
      expect(await page.locator(`${DIALOG} h3`).textContent()).toBe('Compare Fake Stable with…');
      await takeFromDialog('Fake Rock');
      const saved = await savedProject(page);
      expect(saved.meta).toMatchObject({
        name: 'Synthetic Artist - Synthetic Song [Drain] (vs Fake Rock)',
        players: ['Fake Stable', 'Fake Rock'],
      });
      expect(secondOf(saved.project.timeline)).toBe(hashOf(plays.hardRock));
    },
    TIMEOUT,
  );

  it(
    'make a comparison of the top local replay from Compare two…',
    async () => {
      await inLibrary();
      const button = page.locator('#detail [data-action="compare"]');
      expect(await button.textContent()).toBe('Compare two…');
      const top = await page
        .locator('#detail .replay-row[data-replay]')
        .first()
        .getAttribute('data-replay');
      await shots('compare-two', () => page);
      const before = await page.evaluate(() => document.documentElement.dataset.listStyle ?? null);
      await page.setViewportSize(NARROW);
      await page.evaluate(() => {
        document.documentElement.dataset.listStyle = 'grid';
      });
      expect(Math.round((await page.locator('#detail').boundingBox())!.width)).toBe(380);
      const line = async (selector: string) =>
        (await page.locator(`#detail ${selector}`).boundingBox())!.y;
      expect(await line('.detail__compare')).toBeGreaterThan(await line('.subtabs'));
      await saveShot(page, 'entry-compare-two-380');
      await page.evaluate((to) => {
        if (to === null) delete document.documentElement.dataset.listStyle;
        else document.documentElement.dataset.listStyle = to;
      }, before);
      await page.setViewportSize(WIDE);
      await button.click();
      await page.waitForSelector(`${DIALOG} .replay-row[data-replay]`);
      const player = await page
        .locator(`#detail .replay-row[data-replay="${top}"] .pl`)
        .textContent();
      expect(await page.locator(`${DIALOG} h3`).textContent()).toBe(`Compare ${player} with…`);
      await takeFromDialog('Fake Lazer');
      const saved = await savedProject(page);
      expect(saved.meta.players).toEqual([player, 'Fake Lazer']);
      expect(secondOf(saved.project.timeline)).toBe(hashOf(plays.lazer));
    },
    TIMEOUT,
  );

  it(
    'make a comparison from the studio’s header, which the player, a project of two and a narrow window have not',
    async () => {
      await inPlayer(plays.stable);
      await page.locator(HEADER_BUTTON).waitFor({ state: 'attached' });
      await saveShot(page, 'entry-player-1920');
      expect(await page.isVisible(HEADER_BUTTON)).toBe(false);
      await page.click('.studio-toggle');
      await inStudio();
      await saveShot(page, 'entry-studio-1920');
      const own = await savedProject(page);
      expect(own.project.timeline.others).toBeUndefined();
      expect(await page.isVisible(HEADER_BUTTON)).toBe(true);
      await shots('header', () => page.locator('.playback-top'));
      await page.setViewportSize({ width: 1099, height: 800 });
      expect(await page.isVisible(HEADER_BUTTON)).toBe(false);
      await page.setViewportSize(WIDE);
      await page.click(HEADER_BUTTON);
      await page.waitForSelector(`${DIALOG} .replay-row[data-replay]`);
      await takeFromDialog('Fake Faller');
      const made = await savedProject(page);
      expect(made.id).not.toBe(own.id);
      expect(made.meta.name).toBe(`${own.meta.name} (vs Fake Faller)`);
      expect(secondOf(made.project.timeline)).toBe(hashOf(plays.fails));
      expect(await page.isVisible(HEADER_BUTTON)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    'make a comparison from the menu of the project’s name, named after the new opponent alone',
    async () => {
      const from = await savedProject(page);
      await page.click('[data-studio="project-name"]');
      await page.waitForSelector('.version-menu');
      await shots('project-name', () => page);
      await page.click('.version-menu [data-item="compare"]');
      await page.waitForSelector(`${DIALOG} .replay-row[data-replay]`);
      await takeFromDialog('Fake Lazer');
      const made = await savedProject(page);
      expect(made.id).not.toBe(from.id);
      expect(made.meta.name).toBe(from.meta.name.replace(' (vs Fake Faller)', ' (vs Fake Lazer)'));
      expect(made.meta.players).toEqual(['Fake Stable', 'Fake Lazer']);
    },
    TIMEOUT,
  );

  it(
    'leave a replay opened on its own a project of one play',
    async () => {
      await openOwn(plays.stable);
      expect((await savedProject(page)).project.timeline.others).toBeUndefined();
    },
    TIMEOUT,
  );
});

describe('the header of a project of one play', () => {
  it(
    'cuts no other control earlier for its Compare with…, and leaves no room once it is cut',
    async () => {
      await openOwn(plays.stable);
      const widths = (all: boolean): Promise<number[]> =>
        page.locator('.playback-top > *').evaluateAll(
          (children, every) =>
            children
              .filter((one) => !one.classList.contains('studio-compare'))
              .filter((one) => every || getComputedStyle(one).flexGrow === '0')
              .map((one) => Math.round(one.getBoundingClientRect().width)),
          all,
        );
      const compare = page.locator('.studio-compare');
      const shownAs = (): Promise<{ cut: boolean; whole: boolean }> =>
        compare.evaluate(async (one) => {
          // The button is cut or shown by a ResizeObserver, which runs before the next frame.
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const button = one.querySelector('button')!;
          const room = one.getBoundingClientRect().width;
          return { cut: button.classList.contains('is-cut'), whole: room >= button.offsetWidth };
        });
      // A block this wide leaves the bar about 50 px short at 1350 px, so that at some widths the
      // button has only part of its width.
      await page.setViewportSize({ width: 1350, height: 800 });
      await page.locator('.playback-top').evaluate((bar) => {
        const free = [...bar.children]
          .filter((one) => getComputedStyle(one).flexGrow !== '0')
          .reduce((sum, one) => sum + one.getBoundingClientRect().width, 0);
        const block = document.createElement('span');
        block.className = 'wide-block';
        block.style.flex = 'none';
        block.style.width = `${free + 50}px`;
        bar.querySelector('.studio-compare')!.before(block);
      });
      for (let width = 1100; width <= 1600; width += 10) {
        await page.setViewportSize({ width, height: 800 });
        const { cut, whole } = await shownAs();
        expect(cut || whole, `growing, at ${width}`).toBe(true);
      }
      let cuts = 0;
      for (let width = 1100; width <= 1600; width += 10) {
        await page.setViewportSize({ width, height: 800 });
        const { cut, whole } = await shownAs();
        if (cut) cuts += 1;
        else expect(whole, `at ${width}`).toBe(true);
        const shown = await widths(cut);
        await compare.evaluate((one) => {
          (one as HTMLElement).style.display = 'none';
        });
        expect(shown, `at ${width}`).toEqual(await widths(cut));
        await compare.evaluate((one) => {
          (one as HTMLElement).style.display = '';
        });
      }
      expect(cuts).toBeGreaterThan(0);
      await page.locator('.wide-block').evaluate((block) => block.remove());
      await page.setViewportSize(WIDE);
    },
    TIMEOUT,
  );
});

describe('a comparison made from an entry', () => {
  it(
    'turns vertical, swaps the sides, takes another opponent with its name, and undoes and redoes them',
    async () => {
      await inLibrary();
      await localRow(plays.stable).locator('[data-action="replay-menu"]').click();
      await page.click('.menu [data-item="compare"]');
      await page.waitForSelector(`${DIALOG} .replay-row[data-replay]`);
      await takeFromDialog('Fake Rock');
      const vertical = '[data-studio="shape"] [data-shape="vertical"]';
      await page.click(vertical);
      await page.waitForSelector(`${vertical}[aria-pressed="true"]`, { timeout: 60_000 });
      await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
      await inStudio();
      const tall = await savedProjectWhen(
        page,
        ({ project }) => project.timeline.shape === 'vertical',
      );
      expect(secondOf(tall.project.timeline)).toBe(hashOf(plays.hardRock));
      const stored = tall.project.timeline;
      await page.click('[data-studio="inspector"] [data-studio="swap-sides"]');
      const swapped = await savedProjectWhen(
        page,
        ({ project }) => !isDeepStrictEqual(project.timeline, stored),
      );
      await page.click('[data-studio="change-opponent"]');
      await page.waitForSelector(`${DIALOG} .replay-row[data-replay]`);
      await takeFromDialog('Fake Lazer');
      const end = / \(vs Fake Rock\)(?: \d+)? \(Vertical\)$/u;
      expect(tall.meta.name).toMatch(end);
      const stem = tall.meta.name.replace(end, '');
      const named = (name: string): boolean =>
        /^ \(vs Fake Lazer\)(?: \d+)? \(Vertical\)$/u.test(name.slice(stem.length)) &&
        name.startsWith(stem);
      const changed = await savedProjectWhen(
        page,
        ({ project, meta }) =>
          secondOf(project.timeline) === hashOf(plays.lazer) && named(meta.name),
      );
      expect(changed.project.timeline.shape).toBe('vertical');
      await page.click('[data-studio="undo"]');
      const back = await savedProjectWhen(
        page,
        ({ project, meta }) =>
          secondOf(project.timeline) === hashOf(plays.hardRock) && meta.name === tall.meta.name,
      );
      await inStudio();
      expect(back.project.timeline).toEqual(swapped.project.timeline);
      await page.click('[data-studio="undo"]');
      const unswapped = await savedProjectWhen(page, ({ project }) =>
        isDeepStrictEqual(project.timeline, stored),
      );
      expect(unswapped.project.timeline.shape).toBe('vertical');
      await saveShot(page, 'entry-vertical-undone');
      await inStudio();
      await page.click('[data-studio="redo"]');
      await savedProjectWhen(page, ({ project }) =>
        isDeepStrictEqual(project.timeline, swapped.project.timeline),
      );
      await page.click('[data-studio="redo"]');
      const again = await savedProjectWhen(
        page,
        ({ project, meta }) =>
          secondOf(project.timeline) === hashOf(plays.lazer) && meta.name === changed.meta.name,
      );
      await inStudio();
      expect(again.project.timeline).toEqual(changed.project.timeline);
    },
    TIMEOUT,
  );
});
