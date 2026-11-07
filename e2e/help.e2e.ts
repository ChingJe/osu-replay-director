// End-to-end checks of the help: every "?" on the library screen has a section
// in the manual and opens it there; the manual's search; Esc; and the shortcut
// list, which must show exactly the rows of the tables the key handling uses;
// and the manual beside the player, whose Space and Esc must stay in the drawer.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rowLabels, shortcutGroups } from '../packages/web/src/keys/shortcuts.ts';
import { HELP_TOPICS } from '../packages/web/src/help/topics.ts';
import { makePlayableStable } from './fake-osu.ts';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { playbackSnapshot, waitForPlayback } from './player.ts';

let launched: LaunchedApp;
let page: Page;

async function shot(name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, name) });
}

beforeAll(async () => {
  let stableRoot = '';
  launched = await launchApp(
    async ({ tempDir }) => {
      stableRoot = path.join(tempDir, 'osu!');
      await makePlayableStable(stableRoot);
    },
    () => ({ ORD_STABLE_PATH: stableRoot }),
  );
  page = launched.page;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
});

afterAll(async () => {
  expect(launched?.consoleErrors ?? []).toEqual([]);
  await launched?.close();
});

describe('the help', () => {
  it('opens the manual at the section of every "?"', async () => {
    // Every "?" in view, each once (the replays tab's are the same topics as the beatmaps tab's).
    const names = await page.$$eval('button[data-help]', (buttons) => [
      ...new Set(
        buttons
          .filter((button) => button.getClientRects().length > 0)
          .map((button) => button.getAttribute('data-help')!),
      ),
    ]);
    expect(names).toEqual(expect.arrayContaining(['search-syntax', 'rescan', 'lock']));
    for (const name of names) {
      await page.locator(`button[data-help="${name}"]`).filter({ visible: true }).first().click();
      const link = page.locator(`[data-help-manual="${name}"]`);
      await link.waitFor();
      if (name === names[0]) await shot('help-popover.png');
      await link.click();
      await page.waitForSelector('[data-manual="drawer"]:not([hidden])');
      // The popover closed, and the section has the focus and the highlight.
      expect(await page.locator('.popover').count()).toBe(0);
      const section = page.locator(`section[data-topic="${name}"]`);
      expect(await section.evaluate((element) => element === document.activeElement)).toBe(true);
      expect(await section.getAttribute('class')).toContain('is-flash');
      expect(await page.getAttribute('body', 'data-manual')).toBe('open');
      if (name === names[0]) await shot('help-manual-section.png');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
      expect(await page.getAttribute('body', 'data-manual')).toBeNull();
      // The focus is back on the "?".
      expect(
        await page.evaluate(() => document.activeElement?.getAttribute('data-help') ?? null),
      ).toBe(name);
    }
  });

  it('lists every topic and finds sections by their words', async () => {
    await page.click('button[data-help="search-syntax"]');
    await page.click('[data-help-manual="search-syntax"]');
    const sections = await page.$$eval('section[data-topic]', (elements) =>
      elements.map((element) => element.getAttribute('data-topic')),
    );
    expect(new Set(sections)).toEqual(new Set(HELP_TOPICS.map((topic) => topic.id)));

    await page.fill('[data-manual="search"]', 'effects music');
    const visible = () =>
      page.$$eval('section[data-topic]:not([hidden])', (elements) =>
        elements.map((element) => element.getAttribute('data-topic')),
      );
    // The volume topics, the mixer's (its stem faders are Music and Effects) and the shortcut list
    // (its volume keys name them).
    expect(await visible()).toEqual(['volume', 'mixer', 'shortcuts', 'volume-display']);
    expect(await page.textContent('[data-manual="count"]')).toBe('4 matching sections');
    expect(await page.locator('section[data-topic="volume"] mark').allTextContents()).toEqual(
      expect.arrayContaining(['Music', 'Effects']),
    );
    await shot('help-manual-search.png');

    await page.fill('[data-manual="search"]', 'zzzz');
    expect(await visible()).toEqual([]);
    expect(await page.isVisible('.manual__empty')).toBe(true);

    // The first Esc empties the search, the second closes the manual.
    await page.focus('[data-manual="search"]');
    await page.keyboard.press('Escape');
    expect(await page.inputValue('[data-manual="search"]')).toBe('');
    expect((await visible()).length).toBe(HELP_TOPICS.length);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
  });

  it('shows the shortcut list from the same tables as the key handling', async () => {
    await page.click('button[data-help="lock"]');
    await page.click('[data-help-manual="lock"]');
    await page.click('[data-manual="shortcuts"]');
    await page.waitForSelector('dialog[data-dialog="shortcuts"][open]');
    await shot('help-shortcuts.png');
    const shown = await page.$$eval('dialog[data-dialog="shortcuts"] .shortcut-group', (groups) =>
      groups.map((group) => ({
        screen: group.getAttribute('data-shortcuts'),
        rows: [...group.querySelectorAll('dt')].map((dt) => ({
          keys: [...dt.querySelectorAll('kbd')].map((kbd) => kbd.textContent),
          text: dt.nextElementSibling?.textContent,
        })),
      })),
    );
    expect(shown).toEqual(
      shortcutGroups(null).map((table) => ({
        screen: table.screen,
        rows: table.rows.map((row) => ({ keys: rowLabels(row), text: row.text })),
      })),
    );
    // F1 closes the list again, back to the manual.
    await page.keyboard.press('F1');
    await page.waitForSelector('dialog[data-dialog="shortcuts"]', { state: 'detached' });
    expect(await page.isVisible('[data-manual="drawer"]')).toBe(true);

    // F1 in the manual opens it; its link goes back to the manual.
    await page.focus('[data-manual="search"]');
    await page.keyboard.press('F1');
    await page.waitForSelector('dialog[data-dialog="shortcuts"][open]');
    await page.click('[data-shortcuts="manual"]');
    await page.waitForSelector('dialog[data-dialog="shortcuts"]', { state: 'detached' });
    expect(await page.isVisible('[data-manual="drawer"]')).toBe(true);
    await page.click('[data-manual="close"]');
    await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
  });

  it('keeps Space and Shift+Esc in the drawer beside the player', async () => {
    await page.click('button[data-help="search-syntax"]');
    await page.click('[data-help-manual="search-syntax"]');
    await page.waitForSelector('[data-manual="drawer"]:not([hidden])');
    // Enter plays the selected difficulty from outside the drawer; the drawer stays open.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing);
    expect(await page.isVisible('[data-manual="drawer"]')).toBe(true);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing, 5000);

    // Space on a link or a section of the drawer does not play.
    for (const target of ['.manual__toc a', 'section[data-topic="search-syntax"]']) {
      await page.focus(target);
      await page.keyboard.press('Space');
      await page.waitForTimeout(200);
      expect((await playbackSnapshot(page))?.playing, target).toBe(false);
    }

    // Shift+Esc closes the drawer and stays in the player.
    await page.keyboard.press('Shift+Escape');
    await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
    expect(await playbackSnapshot(page)).not.toBeNull();
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });
});
