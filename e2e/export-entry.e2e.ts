// End-to-end check of the export entry in the top bar of the player and the studio: "Export…" is
// the bar's last item, a labelled primary button after a separator line; the export queue's button
// has an icon of its own; and when the bar lacks room for the label beside the controls that give
// way (Mods, Skin) the export button keeps only its icon. The bar's own width decides, so an open
// manual drawer counts.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';
import { openAutoPlay } from './studio-elements.ts';
import { waitForPlayback } from './player.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
});

afterAll(async () => {
  await launched?.close();
});

/**
 * The bar widths (without its padding) from which the label shows: the numbers of the container
 * queries on the top bar in `playback.css`. The studio's bar is the fuller one. Each is at least
 * 24 px above the narrowest bar where the label takes nothing from the Mods and Skin values, with
 * Auto's HDDT and a long skin name (24 characters here; the player's number also holds for 32
 * characters and the beatmap skin's marker).
 */
const PLAYER_LABEL_FROM = 960;
const STUDIO_LABEL_FROM = 1630;
/** A long skin name (24 characters), put in the Skin menu's value to measure its room. */
const LONG_SKIN = 'Neon Pulse Remake (2024)';
const MODS = {
  player: '[data-player="auto-mods"]',
  studio: '[data-player="auto-mods-button"] .val',
} as const;

/** The top bar's width as the container queries see it: without its padding. */
function barContent(): Promise<number> {
  return page.evaluate(() => {
    const top = document.querySelector<HTMLElement>('.playback-top')!;
    const style = getComputedStyle(top);
    return top.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
}

/** Sizes the window so that the top bar is `width` px wide (without its padding). */
async function setBarContent(width: number): Promise<void> {
  const padding = (await page.evaluate(() => window.innerWidth)) - (await barContent());
  await page.setViewportSize({ width: width + padding, height: 900 });
  await expect.poll(barContent).toBe(width);
}

/**
 * What the label costs the controls beside it at the bar's current width: how many px narrower
 * the Mods and the Skin values are with the label than with only the icon (the icon-only state
 * is made by hand), and by how much the bar overflows.
 */
function labelCost(
  modsSelector: string,
): Promise<{ mods: number; skin: number; overflow: number }> {
  return page.evaluate(
    ([selector, skinName]) => {
      const top = document.querySelector<HTMLElement>('.playback-top')!;
      const mods = top.querySelector<HTMLElement>(selector!)!;
      const skin = top.querySelector<HTMLElement>('[data-player="skin"] .val')!;
      const button = top.querySelector<HTMLElement>('#export-video-button')!;
      const label = button.querySelector<HTMLElement>('.playback-export__label')!;
      // A notice in the bar's slot (the one after applying mods) takes room for a few seconds; the
      // bar's lasting state is what is measured.
      for (const toast of top.querySelectorAll('.toast')) toast.remove();
      skin.textContent = skinName!;
      const read = () => ({
        mods: mods.getBoundingClientRect().width,
        skin: skin.getBoundingClientRect().width,
        overflow: top.scrollWidth - top.clientWidth,
      });
      const withLabel = read();
      label.style.display = 'none';
      button.style.width = 'var(--control-sm)';
      button.style.padding = '0';
      const iconOnly = read();
      label.style.removeProperty('display');
      button.style.removeProperty('width');
      button.style.removeProperty('padding');
      return {
        mods: iconOnly.mods - withLabel.mods,
        skin: iconOnly.skin - withLabel.skin,
        overflow: withLabel.overflow,
      };
    },
    [modsSelector, LONG_SKIN] as const,
  );
}

/** Opens the manual drawer from the "?" of the studio's first bin and waits for it. */
async function openManual(): Promise<void> {
  await page.locator('.studio-lib button[data-help]').filter({ visible: true }).first().click();
  await page.locator('.popover [data-help-manual]').click();
  await page.waitForSelector('[data-manual="drawer"]:not([hidden])');
}

async function closeManual(): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
}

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

  it('stays last in the studio, with the label where the bar has room for it', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback-top .studio-workspaces');
    // Auto's HDDT, applied through the Mods picker; the Mods button then shows it.
    await page.click('[data-player="auto-mods-button"]');
    await page.click('[data-player="auto-mods-pop"] [data-auto-mod="HD"]');
    await page.click('[data-player="auto-mods-pop"] [data-auto-mod="DT"]');
    await page.click('[data-player="auto-mods-pop"] [data-action="apply"]');
    await page.waitForSelector('[data-player="auto-mods-pop"]', { state: 'detached' });
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await expect.poll(() => page.textContent(MODS.studio)).toContain('HDDT');
    expect(LONG_SKIN).toHaveLength(24);

    // The bar at the narrowest width with the label: the controls beside it keep what they have
    // with only the icon (none gives way to make room for the label), and nothing overflows.
    await setBarContent(STUDIO_LABEL_FROM);
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(true);
    const cost = await labelCost(MODS.studio);
    expect(cost.mods, 'the Mods value is narrower with the label').toBeLessThanOrEqual(1);
    expect(cost.skin, 'the Skin value is narrower with the label').toBeLessThanOrEqual(1);
    expect(cost.overflow, 'the bar overflows').toBeLessThanOrEqual(0);
    expect(await entryState(page)).toMatchObject({
      lastId: 'export-video-button',
      beforeLastIsSeparator: true,
      primary: true,
      labelVisible: true,
    });
    await shootTopBar('export-entry-studio-top');

    // One px narrower: only the icon, still the last and the primary button.
    await setBarContent(STUDIO_LABEL_FROM - 1);
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(false);
    const narrow = await entryState(page);
    expect(narrow).toMatchObject({
      lastId: 'export-video-button',
      primary: true,
      iconVisible: true,
    });
    expect(narrow.width).toBeLessThanOrEqual(28);
    await shootTopBar('export-entry-studio-top-narrow');
  });

  it('keeps only its icon, still primary, on a window too narrow for the studio’s label', async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(false);
    expect(await entryState(page)).toMatchObject({
      lastId: 'export-video-button',
      primary: true,
      iconVisible: true,
    });
  });

  it('shows the label in the player down to its own width, with HDDT and a long skin name', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-state="ready"]:not([data-studio])');
    await waitForPlayback(page, () => true);
    // The window sizes of laptops that the studio's bar is too full for.
    for (const width of [1280, 1366, 1536]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => (await entryState(page)).labelVisible).toBe(true);
    }
    await setBarContent(PLAYER_LABEL_FROM);
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(true);
    const cost = await labelCost(MODS.player);
    expect(cost.mods, 'the Mods value is narrower with the label').toBeLessThanOrEqual(1);
    expect(cost.skin, 'the Skin value is narrower with the label').toBeLessThanOrEqual(1);
    expect(cost.overflow, 'the bar overflows').toBeLessThanOrEqual(0);
    expect(await entryState(page)).toMatchObject({
      lastId: 'export-video-button',
      beforeLastIsSeparator: true,
      primary: true,
      labelVisible: true,
    });
    await setBarContent(PLAYER_LABEL_FROM - 1);
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(false);
    const narrow = await entryState(page);
    expect(narrow).toMatchObject({
      lastId: 'export-video-button',
      primary: true,
      iconVisible: true,
    });
    expect(narrow.width).toBeLessThanOrEqual(28);
  });

  it('follows the bar’s width, not the window’s: an open manual drawer takes the label away', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(true);
    await openManual();
    expect(await page.getAttribute('body', 'data-manual')).toBe('open');
    expect(await barContent()).toBeLessThan(STUDIO_LABEL_FROM);
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(false);
    expect(await entryState(page)).toMatchObject({ lastId: 'export-video-button', primary: true });
    await closeManual();
    await expect.poll(async () => (await entryState(page)).labelVisible).toBe(true);
  });

  it('is left out, with the line before it, in the thumbnail workspace', async () => {
    // The studio is open from the test before; the thumbnail workspace has buttons of its own.
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"][data-studio]');
    const shown = await page.evaluate(() =>
      ['#export-video-button', '.playback-export__sep'].map(
        (selector) => getComputedStyle(document.querySelector(selector)!).display !== 'none',
      ),
    );
    expect(shown, 'the export button and the line before it show').toEqual([false, false]);
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await expect.poll(async () => (await entryState(page)).lastId).toBe('export-video-button');
  });
});
