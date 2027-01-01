// The library screen with a fake library of many sets and a fake osu! stable folder.
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osrFile } from '../test-support/osr.ts';
import { STABLE_FOLDER, makePlayableStable } from './fake-osu.ts';
import { makeFakeLibrary } from './fake-library.ts';
import type { FakeLibrary } from './fake-library.ts';
import { importFiles, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { addFullestRow, misfits, removeFullestRows, setListWidth } from './replay-rows.ts';
import { savedPrefs } from './saved.ts';
import { SAVES_SHOTS, saveShot } from './shots.ts';

const SET_COUNT = 60;
/** The fake library's sets plus the stable one. */
const ALL_SETS = SET_COUNT + 1;
const STABLE_SET = `stable:${STABLE_FOLDER}`;
const THEMES = ['a', 'b', 'c'] as const;
const LIST_STYLES = ['rows', 'banners', 'grid'] as const;

let launched: LaunchedApp;
let page: Page;
let library: FakeLibrary;

/** Chooses a theme and a list style in the settings' Appearance category. */
async function appearance(theme: string, listStyle: string): Promise<void> {
  await page.click('#settings-button');
  await page.click('[data-category="appearance"]');
  await page.click(`[data-segmented="theme"] [data-value="${theme}"]`);
  await page.click(`[data-segmented="list-style"] [data-value="${listStyle}"]`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.settings', { state: 'detached' });
}

/** Waits for the frames the virtual list renders after a scroll. */
async function frames(): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

/**
 * Clicks the visible part of an element with the mouse. `page.click` first scrolls the element
 * into view, and a banner that is still sliding in (it is set back to the right, so its box
 * reaches past the list's clipped edge) makes it scroll the list sideways, which is not what the
 * app does and not what the test is about.
 */
async function clickWithoutScrolling(selector: string): Promise<void> {
  const point = await page.$eval(selector, (item) => {
    const box = item.getBoundingClientRect();
    const view = item.closest('#beatmap-sets')!.getBoundingClientRect();
    const left = Math.max(box.left, view.left);
    const right = Math.min(box.right, view.right);
    const top = Math.max(box.top, view.top);
    const bottom = Math.min(box.bottom, view.bottom);
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  });
  await page.mouse.click(point.x, point.y);
}

/** The ids of the set items in the DOM, and the list's scroll position and height. */
function listState(): Promise<{ rendered: string[]; scrollTop: number; scrollHeight: number }> {
  return page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('#beatmap-sets')!;
    return {
      // In display order (the DOM order of a virtual list's items is not).
      rendered: [...list.querySelectorAll<HTMLElement>('[data-set-id]')]
        .sort((a, b) => a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft)
        .map((item) => item.dataset.setId!),
      scrollTop: list.scrollTop,
      scrollHeight: list.scrollHeight,
    };
  });
}

/** Sets a range input's value as a user dragging it would. */
async function slide(selector: string, value: number): Promise<void> {
  await page.$eval(
    selector,
    (input, next) => {
      (input as HTMLInputElement).value = String(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
}

const count = (): Promise<string | null> => page.getAttribute('#beatmap-sets', 'data-count');

/**
 * What scrolls sideways on the page: the page itself, or a scroll area whose content is wider
 * than it (described by its id and class). Empty when nothing does.
 */
function sidewaysScrolls(): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) found.push(`page ${root.scrollWidth}`);
    for (const element of document.querySelectorAll<HTMLElement>('.library, .library *')) {
      const overflow = getComputedStyle(element).overflowX;
      if (overflow !== 'auto' && overflow !== 'scroll') continue;
      if (element.scrollWidth > element.clientWidth + 1) {
        found.push(
          `${element.id || element.className} ${element.scrollWidth}/${element.clientWidth}`,
        );
      }
    }
    return found;
  });
}

/** The top bar's buttons that cannot be seen or pressed whole. */
function cutButtons(): Promise<string[]> {
  return page.evaluate(() => {
    const bar = document.querySelector('.library-top .toolbar')!.getBoundingClientRect();
    const found: string[] = [];
    for (const button of document.querySelectorAll<HTMLElement>('.library-top .toolbar button')) {
      if (!button.checkVisibility()) continue;
      const box = button.getBoundingClientRect();
      const middle = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      const whole =
        box.left >= 0 &&
        box.right <= window.innerWidth &&
        box.top >= bar.top &&
        box.bottom <= bar.bottom &&
        button.scrollWidth <= button.clientWidth;
      if (!whole || !button.contains(middle))
        found.push(button.getAttribute('aria-label') ?? button.textContent);
    }
    return found;
  });
}

beforeAll(async () => {
  let stableRoot = '';
  launched = await launchApp(
    async ({ tempDir }) => {
      library = await makeFakeLibrary(path.join(tempDir, 'picked'), SET_COUNT);
      stableRoot = path.join(tempDir, 'osu!');
      await makePlayableStable(stableRoot);
    },
    () => ({ ORD_STABLE_PATH: stableRoot }),
  );
  page = launched.page;
  await page.setViewportSize({ width: 1440, height: 900 });
});

afterAll(async () => {
  await launched?.close();
});

describe('the library screen', () => {
  it('lists the imported sets and the stable one', async () => {
    await page.waitForSelector(`[data-set-id="${STABLE_SET}"]`, { timeout: 60_000 });
    const paths = [...library.sets.map((set) => set.archive), ...library.replays];
    const result = await importFiles(page, paths);
    expect(result.ok).toBe(true);
    await page.waitForSelector(`#beatmap-sets[data-count="${ALL_SETS}"]`, { timeout: 60_000 });
    expect(await page.textContent('#set-count')).toBe(
      `${ALL_SETS} sets · ${library.sets.reduce((n, set) => n + set.versions.length, 1)} difficulties · ${library.replays.length + 1} replays`,
    );
  });

  for (const style of LIST_STYLES) {
    it(`scrolls, selects and plays in the ${style} style`, async () => {
      await appearance('b', style);
      await page.waitForSelector(`#beatmap-sets [data-set-id]`);
      await page.$eval('#beatmap-sets', (list) => {
        list.scrollTop = 0;
      });
      await frames();
      // Only the items in view are in the DOM.
      const top = await listState();
      expect(top.rendered.length).toBeGreaterThan(0);
      expect(top.rendered.length).toBeLessThan(ALL_SETS);
      // Scrolled to the end, the last set is rendered and the first is not.
      await page.$eval('#beatmap-sets', (list) => {
        list.scrollTop = list.scrollHeight;
      });
      await frames();
      const bottom = await listState();
      expect(bottom.scrollTop).toBeGreaterThan(0);
      expect(bottom.rendered).not.toContain(top.rendered[0]);
      const last = bottom.rendered.at(-1)!;
      await clickWithoutScrolling(`#beatmap-sets [data-set-id="${last}"]`);
      expect(
        await page.getAttribute(`#beatmap-sets [data-set-id="${last}"]`, 'aria-selected'),
      ).toBe('true');
      expect(await page.getAttribute('#detail', 'data-set-id')).toBe(last);
      // Revealing a shifted banner does not scroll the list sideways.
      expect(await page.$eval('#beatmap-sets', (list) => list.scrollLeft)).toBe(0);
      // The keys move through the sets too.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('ArrowLeft');
      const previous = await page.getAttribute('#detail', 'data-set-id');
      expect(previous).not.toBe(last);
      expect(
        await page.getAttribute(`#beatmap-sets [data-set-id="${previous}"]`, 'aria-selected'),
      ).toBe('true');
      const before = await listState();
      await page.keyboard.press('Enter');
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      await page.keyboard.press('Escape');
      await page.waitForSelector(`#beatmap-sets[data-count="${ALL_SETS}"] [data-set-id]`);
      await frames();
      expect(await page.getAttribute('#detail', 'data-set-id')).toBe(previous);
      expect(Math.abs((await listState()).scrollTop - before.scrollTop)).toBeLessThanOrEqual(1);
    });
  }

  it('moves through the difficulties with the arrow keys, plays with Enter and returns to the same place', async () => {
    await appearance('b', 'rows');
    await page.$eval('#beatmap-sets', (list) => {
      list.scrollTop = (list.scrollHeight - list.clientHeight) / 2;
    });
    await frames();
    // A set in view that has several difficulties (the stable one has one).
    const inView = await page.evaluate(() => {
      const list = document.querySelector<HTMLElement>('#beatmap-sets')!;
      const box = list.getBoundingClientRect();
      return [...list.querySelectorAll<HTMLElement>('[data-set-id]')]
        .filter((item) => item.getBoundingClientRect().top >= box.top)
        .map((item) => item.dataset.setId!);
    });
    let first = '';
    for (const id of inView) {
      await page.click(`#beatmap-sets [data-set-id="${id}"]`);
      if ((await page.locator('#detail [data-difficulty]').count()) > 1) {
        first = id;
        break;
      }
    }
    expect(first, 'a set with several difficulties is in view').not.toBe('');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const place = () =>
      page.evaluate(() => ({
        set: document.querySelector<HTMLElement>('#detail')?.dataset.setId ?? null,
        difficulty:
          document.querySelector<HTMLElement>('#detail [data-difficulty][aria-selected="true"]')
            ?.dataset.difficulty ?? null,
        difficulties: document.querySelectorAll('#detail [data-difficulty]').length,
      }));
    const start = await place();
    expect(start.set).toBe(first);
    expect(start.difficulties).toBeGreaterThan(1);

    /** The place once it satisfies `check` (the keys act on the next turn of the page). */
    type Place = Awaited<ReturnType<typeof place>>;
    const placeWhen = (check: (now: Place) => boolean): Promise<Place> =>
      untilValue(place, check, { timeoutMs: 10_000 });
    const differs = (from: Place) => (now: Place) =>
      now.set !== from.set || now.difficulty !== from.difficulty;
    const same = (to: Place) => (now: Place) =>
      now.set === to.set && now.difficulty === to.difficulty;

    // Down goes to the next difficulty of the set, up goes back.
    await page.keyboard.press('ArrowDown');
    const second = await placeWhen(differs(start));
    expect(second.set).toBe(first);
    await page.keyboard.press('ArrowUp');
    expect(await placeWhen(same(start))).toEqual(start);
    // Past the set's last difficulty, down goes on into the next set; up comes back.
    let last = start;
    let now = start;
    for (let step = 0; step <= start.difficulties; step++) {
      await page.keyboard.press('ArrowDown');
      now = await placeWhen(differs(last));
      if (now.set !== first) break;
      last = now;
    }
    expect(now.set).not.toBe(first);
    await page.keyboard.press('ArrowUp');
    expect(await placeWhen(same(last))).toEqual(last);

    // Enter plays the selected difficulty; Escape comes back with it still selected and the list
    // where it was.
    const before = await listState();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector(`#beatmap-sets[data-count="${ALL_SETS}"] [data-set-id]`);
    await frames();
    expect(await place()).toEqual(last);
    expect(Math.abs((await listState()).scrollTop - before.scrollTop)).toBeLessThanOrEqual(1);
    // / goes to the search box, and Escape there gives the keys back to the list.
    await page.keyboard.press('Slash');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('library-search');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('library-search');
  });

  it('filters from the panel, which floats over the list', async () => {
    await appearance('b', 'rows');
    const listBox = await page.locator('#beatmap-sets').boundingBox();
    await page.click('#filter-button');
    await page.waitForSelector('#filter-panel:not([hidden])');
    // The panel does not push the list down.
    expect(await page.locator('#beatmap-sets').boundingBox()).toEqual(listBox);
    await slide('#filter-panel [data-range="ar"] input.lo', 8);
    expect(await page.textContent('#filter-chips')).toContain('AR ≥ 8');
    expect(await page.inputValue('#library-search')).toBe('ar>=8');
    expect(await page.textContent('#filter-button .filter-count')).toBe('1');
    const narrowed = Number(await count());
    expect(narrowed).toBeLessThan(ALL_SETS);
    expect(narrowed).toBeGreaterThan(0);
    await waitForStableLayout(page, ['#filter-panel']);
    await saveShot(page, 'library-filter-panel.png');
    await page.click('#filter-panel [data-action="reset-filters"]');
    expect(await count()).toBe(String(ALL_SETS));
    expect(await page.inputValue('#library-search')).toBe('');
    expect(await page.isHidden('#filter-chips')).toBe(true);
    await page.click('#filter-button');
    await page.waitForSelector('#filter-panel', { state: 'hidden' });
  });

  it('takes conditions in the search box, in step with the panel and the chips', async () => {
    await page.fill('#library-search', 'diff=extra ar>9');
    // Only sets with an "Extra" difficulty of AR above 9 are listed, each "1 of n".
    const listed = Number(await count());
    expect(listed).toBeGreaterThan(0);
    expect(listed).toBe(library.sets.filter((set) => set.versions.includes('Extra')).length);
    expect(await page.textContent('#beatmap-sets [data-field="matches"]')).toBe('1 of 6');
    const chips = await page.$$eval('#filter-chips [data-chip]', (items) =>
      items.map((item) => item.getAttribute('data-chip')),
    );
    expect(chips).toEqual(['range:ar', 'difficultyName']);
    // The other difficulties of the selected set are faded in the detail panel.
    expect(await page.locator('#detail .difficulty-row.is-dim').count()).toBe(5);
    expect(await page.textContent('#detail .difficulty-row[aria-selected="true"]')).toContain(
      'Extra',
    );
    // The panel shows the same.
    await page.click('#filter-button');
    expect(await page.textContent('#filter-panel [data-range="ar"] output')).toBe('> 9');
    expect(await page.inputValue('#filter-panel [data-field="difficulty-name"]')).toBe('extra');
    await page.click('#filter-button');
    await saveShot(page, 'library-search-syntax.png');
    // A focused chip opens the panel with Enter, and does not play or delete.
    await page.focus('#filter-chips [data-chip="range:ar"]');
    await page.keyboard.press('Enter');
    expect(await page.isVisible('#filter-panel')).toBe(true);
    expect(await page.$('.playback')).toBeNull();
    await page.click('#filter-button');
    await page.focus('#filter-chips [data-chip="range:ar"]');
    await page.keyboard.press('Delete');
    expect(await page.$('dialog[open]')).toBeNull();
    expect(await page.inputValue('#library-search')).toBe('diff=extra');
    await page.fill('#library-search', 'diff=extra ar>9');
    // Removing a chip rewrites the box.
    await page.click('#filter-chips [data-chip-remove="range:ar"]');
    expect(await page.inputValue('#library-search')).toBe('diff=extra');
    await page.click('#filter-chips [data-action="clear-filters"]');
    expect(await page.inputValue('#library-search')).toBe('');
    expect(await count()).toBe(String(ALL_SETS));
    // A search that finds nothing says so.
    await page.fill('#library-search', 'zzzz');
    expect(await count()).toBe('0');
    expect(await page.isVisible('.list-empty [data-action="clear-filters"]')).toBe(true);
    await page.click('.list-empty [data-action="clear-filters"]');
    expect(await count()).toBe(String(ALL_SETS));
  });

  it('asks before deleting an imported set, and not once told not to', async () => {
    // Two sets of the fake library without replays: the replays tab below keeps its count.
    const [first, second] = library.sets.filter((_, i) => i % 3 !== 0).slice(-2);
    const select = async (title: string): Promise<void> => {
      await page.fill('#library-search', title);
      await page.waitForSelector('#beatmap-sets[data-count="1"]');
      await page.click('#beatmap-sets [data-set-id]');
      await page.waitForSelector('#detail [data-action="set-menu"]');
    };
    await select(first!.title);
    await page.click('#detail [data-action="set-menu"]');
    await page.click('.menu [data-item="delete"]');
    await page.waitForSelector('dialog[data-dialog="confirm-delete"][open]');
    const text = await page.textContent('dialog[data-dialog="confirm-delete"]');
    expect(text).toContain('Delete this beatmap set?');
    expect(text).toContain('Its replays are kept');
    expect(text).toContain('trash');
    await waitForStableLayout(page, ['dialog[data-dialog="confirm-delete"]']);
    await saveShot(page, 'library-delete-confirm.png');
    // Cancel deletes nothing.
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="confirm-delete"]', { state: 'detached' });
    expect(await count()).toBe('1');
    // Confirmed with "Don't ask again", the set goes to the trash.
    await page.click('#detail [data-action="set-menu"]');
    await page.click('.menu [data-item="delete"]');
    await page.check('dialog[data-dialog="confirm-delete"] [data-field="dont-ask"]');
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="confirm"]');
    await page.waitForSelector('#beatmap-sets[data-count="0"]');
    await page
      .locator('.toast', { hasText: 'Deleted the beatmap set.' })
      .waitFor({ timeout: 10_000 });
    // The next delete does not ask.
    await select(second!.title);
    await page.click('#detail [data-action="set-menu"]');
    await page.click('.menu [data-item="delete"]');
    await page.waitForSelector('#beatmap-sets[data-count="0"]');
    expect(await page.$('dialog[data-dialog="confirm-delete"]')).toBeNull();
    const stored = ((await savedPrefs(page)).library as { confirmDelete?: boolean } | undefined)
      ?.confirmDelete;
    expect(stored).toBe(false);
    expect(await readdir(path.join(launched.tempDir, 'trash'))).toHaveLength(2);
    await page.fill('#library-search', '');
    await page.waitForSelector(`#beatmap-sets[data-count="${ALL_SETS - 2}"]`);
  });

  it('asks again as soon as the settings say so', async () => {
    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    await page.click('[data-category="library"]');
    const ask = '[data-setting="ask-before-deleting"] [role="switch"]';
    // Turned off by "Don't ask again" above.
    await page.waitForSelector(`${ask}[aria-checked="false"]`);
    await page.click(ask);
    await page.waitForSelector(`${ask}[aria-checked="true"]`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.click(`#beatmap-sets [data-set-id]:not([data-set-id="${STABLE_SET}"])`);
    await page.click('#detail [data-action="set-menu"]');
    await page.click('.menu [data-item="delete"]');
    await page.waitForSelector('dialog[data-dialog="confirm-delete"][open]');
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="confirm-delete"]', { state: 'detached' });
    expect(await count()).toBe(String(ALL_SETS - 2));
  });

  it('keeps the osu! folder’s items read-only, and lazer-free of “Show in folder”', async () => {
    await page.fill('#library-search', 'synthetic');
    await page.click(`#beatmap-sets [data-set-id="${STABLE_SET}"]`);
    await page.click('#detail [data-action="set-menu"]');
    expect(await page.getAttribute('.menu [data-item="delete"]', 'aria-disabled')).toBe('true');
    expect(await page.textContent('.menu [data-item="delete"]')).toContain('Read-only');
    expect(
      await page.getAttribute('.menu [data-item="show-in-folder"]', 'aria-disabled'),
    ).toBeNull();
    await page.keyboard.press('Escape');
    // A menu whose button goes away (the panel is drawn anew) closes with it.
    await page.click('#detail [data-action="set-menu"]');
    await page.waitForSelector('.menu[role="menu"]');
    await page.$eval('#detail [data-action="set-menu"]', (button) => button.remove());
    await page.waitForSelector('.menu[role="menu"]', { state: 'detached' });
    await page.fill('#library-search', '');
    await page.click(`#beatmap-sets [data-set-id]:not([data-set-id="${STABLE_SET}"])`);
    await page.waitForSelector('#detail [data-action="set-menu"]');
  });

  it('sorts the replays tab by its columns', async () => {
    await page.click('[data-tab="replays"]');
    await page.waitForSelector(`#replay-table[data-count="${library.replays.length + 1}"]`);
    expect(await page.getAttribute('#replay-table', 'data-count')).toBe(
      String(library.replays.length + 1),
    );
    expect(await page.getAttribute('[data-sort="date"]', 'aria-sort')).toBe('descending');
    await page.click('[data-sort="player"]');
    expect(await page.getAttribute('[data-sort="player"]', 'aria-sort')).toBe('ascending');
    const players = await page.$$eval('#replay-table [data-replay]', (rows) =>
      (rows as HTMLElement[])
        .sort((a, b) => a.offsetTop - b.offsetTop)
        .map((row) => row.querySelector('.c-player')?.textContent ?? ''),
    );
    expect([...players].sort((a, b) => a.localeCompare(b))).toEqual(players);
    await page.click('[data-sort="player"]');
    expect(await page.getAttribute('[data-sort="player"]', 'aria-sort')).toBe('descending');
    // Once the helper has computed them, the table shows stars and a pp column, and a row
    // shows its replay with its pp in the panel.
    await page.waitForSelector('[data-sort="pp"]', { timeout: 60_000 });
    await page.waitForSelector('#replay-table .c-stars .sr:not(.sr--unknown)');
    const withPp = await page.$$eval('#replay-table [data-replay]', (rows) =>
      rows
        .filter((row) => /^\d+\.\d$/.test(row.querySelector('.c-pp')?.textContent ?? ''))
        .map((row) => row.getAttribute('data-replay')),
    );
    expect(withPp.length).toBeGreaterThan(0);
    await page.click(`#replay-table [data-replay="${withPp[0]}"]`);
    expect(await page.getAttribute('#replay-panel', 'data-state')).toBe('ready');
    expect(await page.textContent('#replay-panel [data-value="pp"]')).toMatch(/\d/);
    await saveShot(page, 'library-replays-table.png');
    await page.click('[data-tab="beatmaps"]');
  });

  it('keeps each tab’s scroll position across the tabs and the player', async () => {
    await appearance('b', 'rows');
    await page.$eval('#beatmap-sets', (list) => {
      list.scrollTop = list.scrollHeight / 2;
    });
    await frames();
    const middle = await listState();
    await page.click(`#beatmap-sets [data-set-id="${middle.rendered[2]}"]`);
    const scrolled = (await listState()).scrollTop;
    expect(scrolled).toBeGreaterThan(0);
    // To the other tab and back.
    await page.click('[data-tab="replays"]');
    await page.click('[data-tab="beatmaps"]');
    await frames();
    expect(Math.abs((await listState()).scrollTop - scrolled)).toBeLessThanOrEqual(1);
    // Into the player from the replays tab, and back.
    await page.click('[data-tab="replays"]');
    await page.dblclick('#replay-table [data-replay]:not([data-unknown])');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#replay-table[data-count]');
    await page.click('[data-tab="beatmaps"]');
    await frames();
    expect(Math.abs((await listState()).scrollTop - scrolled)).toBeLessThanOrEqual(1);
  });

  it('lists the library’s keys with F1, from the same table the keys use', async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('F1');
    await page.waitForSelector('dialog[data-dialog="shortcuts"][open]');
    const groups = await page.$$eval('dialog[data-dialog="shortcuts"] .shortcut-group', (items) =>
      items.map((item) => item.getAttribute('data-shortcuts')),
    );
    expect(groups).toEqual(['library', 'common']);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="shortcuts"]', { state: 'detached' });
    // / goes to the search box.
    await page.keyboard.press('Slash');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('library-search');
    await page.keyboard.press('Escape');
  });

  it('shows the library’s location in the settings, which the tests’ ORD_DATA_DIR fixes', async () => {
    await page.click('#settings-button');
    await page.click('[data-category="library"]');
    await page.waitForSelector('[data-setting="library-location"] [data-field="library-facts"]');
    expect(await page.textContent('[data-setting="library-location"] .setting-path')).toBe(
      launched.dataDir,
    );
    // ORD_DATA_DIR pins the library, so it cannot be moved from here.
    expect(await page.isDisabled('[data-action="change-library"]')).toBe(true);
    expect(await page.isDisabled('[data-action="reset-library"]')).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  });

  it('never scrolls sideways at 1280×720 or 1920×1080', async () => {
    for (const size of [
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(size);
      for (const style of LIST_STYLES) {
        await appearance('b', style);
        for (const tab of ['beatmaps', 'replays']) {
          await page.click(`[data-tab="${tab}"]`);
          await frames();
          expect(await sidewaysScrolls(), `${size.width} ${style} ${tab}`).toEqual([]);
        }
        await page.click('[data-tab="beatmaps"]');
        await page.click('#filter-button');
        expect(await sidewaysScrolls(), `${size.width} ${style} filters`).toEqual([]);
        await page.click('#filter-button');
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  // Half of a 1920 px wide screen.
  it('wraps the top row in a window of 960 px, every button whole', async () => {
    await page.setViewportSize({ width: 960, height: 1040 });
    for (const theme of THEMES) {
      await appearance(theme, 'banners');
      for (const tab of ['beatmaps', 'replays']) {
        await page.click(`[data-tab="${tab}"]`);
        await frames();
        await saveShot(page, `library-top-960-${theme}-${tab}`, {
          clip: { x: 0, y: 0, width: 960, height: 140 },
        });
        expect(await sidewaysScrolls(), `${theme} ${tab}`).toEqual([]);
        expect(await cutButtons(), `${theme} ${tab}`).toEqual([]);
      }
      await page.click('[data-tab="beatmaps"]');
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  it('shows a vertical scrollbar on the set list and the replays table', async () => {
    // The scrollbar takes room beside the content; a hidden or overlaid one would not.
    const scrollbar = (selector: string) =>
      page.$eval(selector, (element) => ({
        overflows: element.scrollHeight > element.clientHeight,
        width: (element as HTMLElement).offsetWidth - element.clientWidth,
      }));
    for (const theme of THEMES) {
      for (const style of LIST_STYLES) {
        await appearance(theme, style);
        await frames();
        const list = await scrollbar('#beatmap-sets');
        expect(list.overflows, `${theme} ${style}`).toBe(true);
        expect(list.width, `${theme} ${style}`).toBeGreaterThan(0);
        // The banners' offsets and arc still do not scroll the list sideways.
        expect(await sidewaysScrolls(), `${theme} ${style}`).toEqual([]);
      }
      await page.click('[data-tab="replays"]');
      await frames();
      const table = await scrollbar('#replay-table');
      expect(table.overflows, theme).toBe(true);
      expect(table.width, theme).toBeGreaterThan(0);
      await page.click('[data-tab="beatmaps"]');
    }
  });

  for (const theme of THEMES) {
    for (const style of LIST_STYLES) {
      it.runIf(SAVES_SHOTS)(`shows theme ${theme} with ${style}`, async () => {
        await appearance(theme, style);
        await page.click(`#beatmap-sets [data-set-id]`);
        // Past the thumbnails' fade-in and the detail panel's.
        await page.waitForFunction(
          () =>
            document.querySelectorAll('#beatmap-sets [data-thumb-loading]').length === 0 &&
            document.querySelectorAll('#beatmap-sets [data-thumb="ready"]').length > 0,
        );
        await waitForStableLayout(page, ['#detail', '#beatmap-sets']);
        await saveShot(page, `library-${theme}-${style}.png`);
      });
    }
  }

  it('decodes banner pictures again, cut to the new band, when the list is resized', async () => {
    await appearance('a', 'banners');
    /** The first banner's canvas and its box, in device pixels. */
    const fit = () =>
      page.evaluate(() => {
        const art = document.querySelector<HTMLElement>('#beatmap-sets .library-set__art')!;
        const canvas = art.querySelector('canvas')!;
        return {
          ready: canvas.classList.contains('is-in'),
          canvas: { w: canvas.width, h: canvas.height },
          box: {
            w: art.clientWidth * window.devicePixelRatio,
            h: art.clientHeight * window.devicePixelRatio,
          },
        };
      });
    /**
     * The canvas holds the band the box shows: its height is its width times the box's
     * proportions (within two pixels of rounding), and it is at least as wide as the box.
     */
    const fits = ({ ready, canvas, box }: Awaited<ReturnType<typeof fit>>): boolean =>
      ready && Math.abs(canvas.h - (canvas.w * box.h) / box.w) <= 2 && canvas.w >= box.w;
    // The box is a different width at each size, so a band cut for the first no longer fits.
    for (const size of [
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(size);
      await untilValue(fit, fits);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  it('keeps the replay list’s head over its columns, and a name of 15 letters readable', async () => {
    const name = 'WWWWWWWWWWWWWWW';
    const { title } = library.sets[0]!;
    const sets = await invoke(page, 'library.listBeatmapSets', {});
    const beatmapMd5 = sets.find((set) => set.title === title)!.difficulties[0]!.md5;
    const replay = path.join(launched.tempDir, 'long-name.osr');
    await writeFile(replay, osrFile({ beatmapMd5, playerName: name, counts: { n300: 1 } }));
    expect((await importFiles(page, [replay])).ok).toBe(true);
    await page.fill('#library-search', title);
    await page.locator('#beatmap-sets [data-set-id]', { hasText: title }).click();
    const list = '#detail .replay-rows';
    const row = page.locator(`${list} [data-replay]`, { hasText: name });
    await row.waitFor();
    expect(await row.locator('.failed-note').textContent()).toMatch(/^Failed at \d+%$/);
    const label = row.locator('.pl');
    const widths = () =>
      label.evaluate((node) => ({ shown: node.clientWidth, whole: node.scrollWidth }));

    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of THEMES) {
      await appearance(theme, 'banners');
      expect(await misfits(page, list), theme).toEqual([]);
      const { shown, whole } = await widths();
      expect(shown, theme).toBe(whole);
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    expect(await misfits(page, list), 'wide').toEqual([]);

    // The narrowest detail panel: the grid style's, in a small window.
    await page.setViewportSize({ width: 1180, height: 720 });
    await appearance('c', 'grid');
    expect(await misfits(page, list), 'narrow').toEqual([]);
    expect(
      await page.$eval('#detail .detail__scroll', (node) => node.scrollWidth - node.clientWidth),
    ).toBe(0);
    const { shown, whole } = await widths();
    expect(shown).toBeLessThan(whole);
    // Room for 8 of the 15 equal letters and the ellipsis, which is no wider than one.
    expect(shown).toBeGreaterThanOrEqual((whole / name.length) * 9);
    await label.hover();
    expect(await label.getAttribute('data-tip')).toBe(name);

    await addFullestRow(page, list);
    // The grid style's panel in a window of 1536 px: between the narrowest and the usual.
    await page.setViewportSize({ width: 1536, height: 864 });
    expect(await misfits(page, list), '1536').toEqual([]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await appearance('c', 'banners');
    await addFullestRow(page, list);
    for (const width of [300, 425, 525, 560, 605, 640, 800, 1200]) {
      await setListWidth(page, width);
      // From 560 px the name has room to be whole.
      const whole = width >= 560;
      expect(await misfits(page, list, { whole }), `${width}`).toEqual([]);
    }
    await setListWidth(page, null);

    // The words the narrow panel's buttons leave out must not make the page taller.
    await appearance('c', 'grid');
    await page.$eval(list, (element) => {
      for (let i = 0; i < 100; i++) element.append(element.lastElementChild!.cloneNode(true));
    });
    const taller = await page.$eval('#detail', (node) => node.scrollHeight - node.clientHeight);
    expect(taller).toBe(0);
    await removeFullestRows(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.fill('#library-search', '');
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
