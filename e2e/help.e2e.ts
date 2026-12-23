// End-to-end checks of the help: every "?" on the library screen has a section
// in the manual and opens it there; the manual's search; Esc; and the shortcut
// list, which must show exactly the rows of the tables the key handling uses;
// and the manual beside the screens, whose Space must stay in the drawer and which Esc closes first.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rowLabels, shortcutGroups } from '../packages/web/src/keys/shortcuts.ts';
import { manualUrl } from '../packages/web/src/help/manual-links.ts';
import { HELP_TOPICS } from '../packages/web/src/help/topics.ts';
import { makePlayableStable } from './fake-osu.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { playbackSnapshot, waitForPlayback } from './player.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 200;

let launched: LaunchedApp;
let page: Page;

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
      if (name === names[0]) await saveShot(page, 'help-popover.png');
      await link.click();
      await page.waitForSelector('[data-manual="drawer"]:not([hidden])');
      // The popover closed, and the section has the focus and the highlight.
      expect(await page.locator('.popover').count()).toBe(0);
      const section = page.locator(`section[data-topic="${name}"]`);
      expect(await section.evaluate((element) => element === document.activeElement)).toBe(true);
      expect(await section.getAttribute('class')).toContain('is-flash');
      expect(await page.getAttribute('body', 'data-manual')).toBe('open');
      if (name === names[0]) await saveShot(page, 'help-manual-section.png');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
      expect(await page.getAttribute('body', 'data-manual')).toBeNull();
      // The focus is back on the "?".
      expect(
        await page.evaluate(() => document.activeElement?.getAttribute('data-help') ?? null),
      ).toBe(name);
    }
  });

  it('opens a popover by pointing at its "?", and keeps it when it is clicked', async () => {
    const popover = '.popover.is-open';
    const lock = 'button[data-help="lock"]';
    await page.hover(lock);
    await page.waitForSelector(popover);
    expect(await page.getAttribute(lock, 'aria-expanded')).toBe('true');
    // Leaving closes it; the popover also stays while the pointer is on it.
    await page.mouse.move(2, 2);
    await page.waitForSelector(popover, { state: 'detached' });
    expect(await page.getAttribute(lock, 'aria-expanded')).toBe('false');
    await page.hover(lock);
    await page.waitForSelector(popover);
    await page.hover(popover);
    await quietFor(QUIET_MS * 2);
    expect(await page.locator(popover).count()).toBe(1);
    await page.mouse.move(2, 2);
    await page.waitForSelector(popover, { state: 'detached' });
    // A click pins it: the pointer can leave. A second click closes it.
    await page.click(lock);
    await page.mouse.move(2, 2);
    await quietFor(QUIET_MS * 2);
    expect(await page.locator(popover).count()).toBe(1);
    await page.click(lock);
    expect(await page.locator(popover).count()).toBe(0);
    // Esc closes a pinned one and a hover one, and the focus is on the "?".
    await page.click(lock);
    await page.keyboard.press('Escape');
    expect(await page.locator(popover).count()).toBe(0);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-help'))).toBe(
      'lock',
    );
    // A popover that hovering opened does not take the focus from a field being typed in (the
    // pointer has to leave the "?" and come back for it to open).
    await page.mouse.move(2, 2);
    await page.hover(lock);
    await page.waitForSelector(popover);
    await page.focus('[data-field="search"], input[type="search"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector(popover, { state: 'detached' });
    // (The search field may give up the focus on Esc itself; it must not go to the "?".)
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-help'))).toBeNull();
    await page.mouse.move(2, 2);
    // A press elsewhere closes it too.
    await page.click(lock);
    await page.mouse.click(2, 2);
    expect(await page.locator(popover).count()).toBe(0);
    await page.mouse.move(2, 2);
  });

  it('closes a popover whose "?" goes away, and does not let it block the next one', async () => {
    const popover = '.popover.is-open';
    await page.click('button[data-help="lock"]');
    await page.waitForSelector(popover);
    expect(await page.getAttribute('button[data-help="lock"]', 'aria-controls')).toBe(
      await page.getAttribute(popover, 'id'),
    );
    // The panel draws its "?" again: the button is taken out of the page, and put back later.
    await page.evaluate(() => {
      const button = document.querySelector('button[data-help="lock"]')!;
      (window as unknown as { __helpHome: [Node, Node | null, Element] }).__helpHome = [
        button.parentNode!,
        button.nextSibling,
        button,
      ];
      button.remove();
    });
    await page.waitForSelector(popover, { state: 'detached' });
    // The pinned popover no longer shuts out the others.
    await page.hover('button[data-help="search-syntax"]');
    await page.waitForSelector(popover);
    await page.keyboard.press('Escape');
    await page.waitForSelector(popover, { state: 'detached' });
    await page.evaluate(() => {
      const [parent, next, button] = (
        window as unknown as { __helpHome: [Node, Node | null, Element] }
      ).__helpHome;
      parent.insertBefore(button, next);
    });
  });

  it('opens a popover when its "?" is tabbed to, and not when the focus is only given back', async () => {
    const lock = 'button[data-help="lock"]';
    await page.focus(lock);
    await quietFor(QUIET_MS * 2);
    expect(await page.locator('.popover.is-open').count()).toBe(0);
    // The control before it in the tab order.
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-help'))).toBe(
      'lock',
    );
    await page.waitForSelector('.popover.is-open');
    await page.keyboard.press('Tab');
    await page.waitForSelector('.popover.is-open', { state: 'detached' });
  });

  it('links every section of the manual to the online manual', async () => {
    await page.click('button[data-help="lock"]');
    await page.click('[data-help-manual="lock"]');
    const links = await page.$$eval('a[data-manual-online]', (anchors) =>
      anchors.map((anchor) => ({
        topic: anchor.getAttribute('data-manual-online'),
        href: (anchor as HTMLAnchorElement).href,
        target: anchor.getAttribute('target'),
      })),
    );
    // One link per section (the manual lists them by chapter, not in the order of the topics).
    expect(links.map((link) => link.topic).sort()).toEqual(
      HELP_TOPICS.map((topic) => topic.id).sort(),
    );
    for (const link of links) {
      expect(link.href).toMatch(/^https:\/\//);
      expect(link.target).toBe('_blank');
      const topic = HELP_TOPICS.find((candidate) => candidate.id === link.topic)!;
      expect(link.href).toBe(manualUrl(topic.id, topic.screen));
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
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
    await saveShot(page, 'help-manual-search.png');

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
    await saveShot(page, 'help-shortcuts.png');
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

  it('closes the popover on top at Esc, not the player behind it', async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    // A click on its title takes the focus off its sliders.
    await page.click('[aria-controls="volume-popover"]');
    await page.click('#volume-popover h4');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#volume-popover', { state: 'hidden' });
    expect(await playbackSnapshot(page)).not.toBeNull();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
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
    await waitForPlayback(page, (state) => !state.playing, 20_000);

    // Space on a link or a section of the drawer does not play.
    for (const target of ['.manual__toc a', 'section[data-topic="search-syntax"]']) {
      await page.focus(target);
      await page.keyboard.press('Space');
      await quietFor(QUIET_MS);
      expect((await playbackSnapshot(page))?.playing, target).toBe(false);
    }

    // Shift+Esc closes the drawer and stays in the player.
    await page.keyboard.press('Shift+Escape');
    await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
    expect(await playbackSnapshot(page)).not.toBeNull();
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  });

  it('closes the manual at the first Esc with the focus on the screen behind it', async () => {
    const drawer = '[data-manual="drawer"]';
    const openManual = async (help: string): Promise<void> => {
      await page.locator(`button[data-help="${help}"]`).filter({ visible: true }).first().click();
      await page.click(`[data-help-manual="${help}"]`);
      await page.waitForSelector(`${drawer}:not([hidden])`);
    };
    const escapeManual = async (): Promise<void> => {
      await page.keyboard.press('Escape');
      await page.waitForSelector(drawer, { state: 'hidden' });
    };

    // The library's search: the key empties it first.
    await openManual('search-syntax');
    await page.fill('#library-search', 'ar>1');
    await page.keyboard.press('Escape');
    await expect.poll(() => page.inputValue('#library-search')).toBe('');
    expect(await page.isVisible(drawer)).toBe(true);
    await escapeManual();

    await page.click('#settings-button');
    await page.click('[data-category="playback"]');
    await page.waitForSelector('.settings__page[data-category="playback"]');
    await openManual('settings-cursor-size');
    await page.focus('.settings__cat[data-category="playback"]');
    await escapeManual();
    expect(await page.isVisible('.settings')).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await openManual('studio');
    const clip = page.locator('.tl-clip[data-clip="results"]');
    await clip.click();
    await expect.poll(() => clip.getAttribute('aria-selected')).toBe('true');
    await escapeManual();
    expect(await clip.getAttribute('aria-selected')).toBe('true');
    await page.keyboard.press('Escape');
    await expect.poll(() => clip.getAttribute('aria-selected')).toBe('false');
    expect(await page.locator('.playback[data-studio]').count()).toBe(1);
  });
});
