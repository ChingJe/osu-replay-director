// End-to-end check of the studio library's sections: the four tabs have a frame of their own, each
// section folds by its head like a bin of a video editor, the Media tab lists Imported above
// Project, and what was folded is still folded after the app is started again (it is kept for this
// computer, not in the project). Screenshots of the four tabs go to `test-results/e2e`.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const head = (id: string): string => `.studio-lib [data-bin="${id}"]`;
const fold = (id: string): string => `.studio-lib [data-bin-fold="${id}"]`;
const body = (id: string): string => `.studio-lib [data-bin-body="${id}"]`;

async function open(): Promise<void> {
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
}

async function show(name: string): Promise<void> {
  await page.click(`.studio-lib [data-tab="${name}"]`);
  await page.waitForSelector('.studio-lib [data-bin]');
}

const shot = (name: string): Promise<unknown> =>
  saveShot(page.locator('.studio-lib'), `library-${name}`);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await open();
}, 120_000);

afterAll(async () => {
  await launched?.close().catch(() => {});
});

describe('the library panel', () => {
  it('has a strip of tabs with a line under it, and a line under each section head', async () => {
    const lines = await page.evaluate(() => {
      const tabs = document.querySelector('.studio-lib .studio-tabs') as HTMLElement;
      const style = getComputedStyle(tabs);
      const first = document.querySelector('.studio-lib [data-bin]') as HTMLElement;
      return {
        tabsBorder: style.borderBottomWidth,
        headBorder: getComputedStyle(first).borderBottomWidth,
        tabs: [...tabs.querySelectorAll('button')].map((b) => b.textContent),
      };
    });
    expect(lines.tabsBorder).toBe('1px');
    expect(lines.headBorder).toBe('1px');
    expect(lines.tabs).toEqual(['Layouts', 'Elements', 'Media', 'Transitions']);
    for (const name of ['layouts', 'elements', 'media', 'transitions']) {
      await show(name);
      // Nothing is cut off: every tab name fits its tab, and the panel does not scroll sideways.
      const clipped = await page.evaluate(() => {
        const tabs = [...document.querySelectorAll<HTMLElement>('.studio-lib .studio-tab')];
        const body = document.querySelector<HTMLElement>('.studio-lib .studio-panel__body')!;
        return {
          tabs: tabs
            .filter((tab) => tab.scrollWidth > tab.clientWidth)
            .map((tab) => tab.textContent),
          sideways: body.scrollWidth > body.clientWidth,
          heads: [...body.querySelectorAll<HTMLElement>('.studio-bin__head')]
            .filter((node) => node.scrollWidth > node.clientWidth)
            .map((node) => node.dataset.bin),
        };
      });
      expect(clipped).toEqual({ tabs: [], sideways: false, heads: [] });
      await shot(name);
    }
  });

  it('shows a tab’s content within the click that chose it', async () => {
    await show('layouts');
    // `show` only waits for a section, which every tab has: wait for the tab itself.
    await page.waitForSelector('.studio-lib [data-tab="layouts"][aria-selected="true"]');
    // A press, its release and its click in one task, as the browser sends them, and the reading
    // in the same task: whatever draws the tab later is too late for it.
    const shown = await page.evaluate(() => {
      const tab = document.querySelector<HTMLElement>('.studio-lib [data-tab="media"]')!;
      const pointer = (type: string, buttons: number): void => {
        tab.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, buttons }));
      };
      pointer('pointerdown', 1);
      pointer('pointerup', 0);
      tab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return {
        selected: document.querySelector('.studio-lib [aria-selected="true"]')?.textContent,
        firstBin: document.querySelector('.studio-lib [data-bin]')?.getAttribute('data-bin'),
      };
    });
    expect(shown).toEqual({ selected: 'Media', firstBin: 'media-imported' });
  });

  it('lists Imported, with Add file…, above Project on the Media tab', async () => {
    await show('media');
    const order = await page.$$eval('.studio-lib [data-bin]', (heads) =>
      heads.map((node) => node.getAttribute('data-bin')),
    );
    expect(order).toEqual(['media-imported', 'media-project']);
    expect(await page.locator(`${head('media-imported')} [data-media-add="file"]`).count()).toBe(1);
  });

  it('keeps no long explanation under the rows: the old notes are tips now', async () => {
    await show('transitions');
    const text = (await page.textContent('.studio-lib [data-studio="library"], .studio-lib'))!;
    expect(text).not.toContain('Drop one on a clip');
    expect(text).not.toContain('whatever is below it');
    const dip = await page.getAttribute('[data-transition-row="dipToBlack"]', 'data-tip');
    expect(dip).toContain('opaque');
    expect(dip).not.toContain('every track below');
    await show('media');
    expect(await page.locator('[data-media-legend]').count()).toBe(0);
  });

  it('folds a section by its head and unfolds it again', async () => {
    await show('media');
    expect(await page.isVisible(body('media-project'))).toBe(true);
    await page.click(head('media-project'));
    expect(await page.isVisible(body('media-project'))).toBe(false);
    expect(await page.getAttribute(fold('media-project'), 'aria-expanded')).toBe('false');
    await page.click(head('media-project'));
    expect(await page.isVisible(body('media-project'))).toBe(true);
    // A button in the head does not fold it.
    await page.click(`${head('media-imported')} [data-media-import]`);
    await page.keyboard.press('Escape');
    expect(await page.isVisible(body('media-imported'))).toBe(true);
    await page.keyboard.press('Escape');
  });

  it('folds with the keyboard from a real button, and keeps the focus when the panel is drawn again', async () => {
    await show('media');
    expect(await page.locator(fold('media-project')).evaluate((node) => node.tagName)).toBe(
      'BUTTON',
    );
    await page.focus(fold('media-project'));
    await page.keyboard.press('Enter');
    expect(await page.isVisible(body('media-project'))).toBe(false);
    await page.keyboard.press('Space');
    expect(await page.isVisible(body('media-project'))).toBe(true);
    // Every action is a sibling of the fold button, not inside it.
    expect(await page.locator(`${fold('media-imported')} button`).count()).toBe(0);
    // The panel is drawn again (the tab is shown again): the focus is on the same fold button.
    await page.focus(fold('media-project'));
    await page.evaluate(() => {
      const tab = document.querySelector<HTMLElement>('.studio-lib [data-tab="media"]')!;
      tab.click();
    });
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute('data-bin-fold') ?? null),
    ).toBe('media-project');
  });

  it('keeps what was folded after the app is started again', async () => {
    await show('media');
    await page.click(head('media-project'));
    await show('elements');
    await page.click(head('elements-own'));
    await show('transitions');
    await page.click(head('transitions-video'));
    expect(await page.isVisible(body('transitions-video'))).toBe(false);
    await shot('folded-transitions');
    // The panel is drawn again with the same state when a tab is left and come back to.
    await show('media');
    expect(await page.isVisible(body('media-project'))).toBe(false);
    launched = await launched.restart();
    page = launched.page;
    await open();
    await show('media');
    expect(await page.isVisible(body('media-project'))).toBe(false);
    expect(await page.isVisible(body('media-imported'))).toBe(true);
    await shot('media-folded-project');
    await show('elements');
    expect(await page.isVisible(body('elements-own'))).toBe(false);
    expect(await page.isVisible(body('elements-hidden'))).toBe(true);
    await show('transitions');
    expect(await page.isVisible(body('transitions-video'))).toBe(false);
  }, 180_000);
});
