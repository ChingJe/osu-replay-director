// End-to-end check of the export entry in the top bar of the player and the studio: "Export…" is
// the bar's last item, a labelled primary button after a separator line; the export queue's button
// has an icon of its own; and on a narrow window the export button keeps only its icon.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';
import { openAutoPlay } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
});

afterAll(async () => {
  await launched?.close();
});

interface EntryState {
  lastId: string;
  beforeLastIsSeparator: boolean;
  primary: boolean;
  labelVisible: boolean;
  label: string;
  iconVisible: boolean;
  exportIcon: string | null;
  queueIcon: string | null;
  width: number;
  overflow: number;
}

/** How the top bar's export entry and the queue's button look now. */
function entryState(target: Page): Promise<EntryState> {
  return target.evaluate(() => {
    const top = document.querySelector<HTMLElement>('.playback-top');
    const button = document.querySelector<HTMLElement>('#export-video-button');
    if (top === null || button === null) throw new Error('No top bar or export button');
    const items = [...top.children].filter(
      (child) => getComputedStyle(child).display !== 'none' && !(child as HTMLElement).hidden,
    );
    const label = button.querySelector<HTMLElement>('.playback-export__label');
    const svg = button.querySelector<SVGElement>('svg');
    return {
      lastId: items.at(-1)?.id ?? '',
      beforeLastIsSeparator: items.at(-2)?.classList.contains('toolbar__sep') ?? false,
      primary: button.classList.contains('btn--primary'),
      labelVisible: label !== null && label.getBoundingClientRect().width > 0,
      label: label?.textContent ?? '',
      iconVisible: svg !== null && svg.getBoundingClientRect().width > 0,
      exportIcon: svg?.getAttribute('data-icon') ?? null,
      queueIcon:
        document.querySelector('#export-queue-button > svg.icon')?.getAttribute('data-icon') ??
        null,
      width: button.getBoundingClientRect().width,
      overflow: top.scrollWidth - top.clientWidth,
    };
  });
}

/** Saves a picture of the top bar in the dark and in the light mode. */
async function shootTopBar(name: string): Promise<void> {
  const before = await page.evaluate(() => document.documentElement.dataset.mode ?? null);
  for (const mode of ['dark', 'light'] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.mode = value;
    }, mode);
    await saveShot(page.locator('.playback-top'), `${name}-${mode}`);
  }
  await page.evaluate((value) => {
    if (value === null) delete document.documentElement.dataset.mode;
    else document.documentElement.dataset.mode = value;
  }, before);
}

describe('The export entry of the top bar', () => {
  it('is the player top bar’s last item, a labelled primary button', async () => {
    await openAutoPlay(launched);
    await page.setViewportSize({ width: 1600, height: 900 });
    const state = await entryState(page);
    expect(state).toMatchObject({
      lastId: 'export-video-button',
      beforeLastIsSeparator: true,
      primary: true,
      labelVisible: true,
      label: 'Export…',
      iconVisible: true,
      exportIcon: 'film',
    });
    // The queue's button (shown once something is queued) has an icon of its own.
    expect(state.queueIcon).not.toBeNull();
    expect(state.queueIcon).not.toBe(state.exportIcon);
    await shootTopBar('export-entry-player-top');
    await page.click('#export-video-button');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  });

  it('stays last in the studio, after the studio’s own controls', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback-top .studio-workspaces');
    // The studio's bar is the fuller one: at the narrowest width where the label shows, the
    // controls beside it keep their whole text (none gives way to make room for the label).
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(true);
    const cut = await page.evaluate(() =>
      [
        '[data-player="auto-mods-button"] .val',
        '[data-select="player-skin"] .val',
        '.playback-title',
      ].filter((selector) => {
        const node = document.querySelector(selector);
        return node === null || node.scrollWidth > node.clientWidth + 1;
      }),
    );
    expect(cut, 'controls cut beside the label').toEqual([]);
    expect(await entryState(page)).toMatchObject({
      lastId: 'export-video-button',
      beforeLastIsSeparator: true,
      primary: true,
      labelVisible: true,
    });
    await shootTopBar('export-entry-studio-top');
  });

  it('keeps only its icon, still primary, on a narrow window', async () => {
    await page.setViewportSize({ width: 1599, height: 900 });
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(false);
    const state = await entryState(page);
    expect(state).toMatchObject({
      lastId: 'export-video-button',
      primary: true,
      iconVisible: true,
    });
    expect(state.width).toBeLessThanOrEqual(28);
    await shootTopBar('export-entry-studio-top-narrow');
  });
});
