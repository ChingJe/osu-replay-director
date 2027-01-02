// The library's Projects tab with several versions of a play's project.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { newProjectId } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { addElement, openAutoStudio } from './studio-elements.ts';
import { waitForStableLayout } from './layout.ts';
import { saveShot } from './shots.ts';
import { calendarNow, spacedBy } from './timing.ts';
import { leaveToLibrary } from './screen-report.ts';

let launched: LaunchedApp;
let page: Page;
/** The name of the version the play is first made with: the play's title. */
let title = '';
let realKey = '';

const OTHER_MD5 = 'f'.repeat(32);
const LIST = '#project-list';
/** Projects are listed by time, so the next one is made in a later millisecond. */
const DISTINCT_TIME_MS = 30;
const DIALOG = 'dialog[data-dialog="version-name"]';

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
] as const;

async function shot(name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await waitForStableLayout(page, [LIST]);
    await saveShot(page, `projects-tab-${name}-${size.width}`);
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await waitForStableLayout(page, [LIST]);
}

/** The play with this key's group of the tab. */
const group = (key: string) => page.locator(`${LIST} [data-play="${key}"]`);

/** The names of the version rows of a group, as listed. */
async function names(key: string): Promise<string[]> {
  return group(key).locator('[data-project] .project-row__name b').allTextContents();
}

/** The keys of the plays as listed, top to bottom. */
const playKeys = (): Promise<(string | null)[]> =>
  page
    .locator(`${LIST} [data-play]`)
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-play')));

async function projectsTab(): Promise<void> {
  if ((await page.locator('.library-top').count()) === 0) {
    await leaveToLibrary(page);
  }
  await page.click('.tabs [data-tab="projects"]');
  await page.waitForSelector(`${LIST}[data-state="ready"]`);
}

/** Waits until the studio of the play is open. */
async function inStudio(): Promise<void> {
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  if ((await page.locator('.playback[data-studio]').count()) === 0)
    await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  await page.waitForSelector('[data-studio="project-name"]');
}

const openName = (): Promise<string> =>
  page.locator('[data-studio="project-name"] .studio-project__text').innerText();

/** Opens the menu of the row of the version named `name`, and picks `item`. */
async function rowMenu(name: string, item: string): Promise<void> {
  const exactly = new RegExp(`^${name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  const row = page.locator(`${LIST} [data-project]`, {
    has: page.locator('.project-row__name b', { hasText: exactly }),
  });
  await row.locator('[data-action="project-menu"]').click();
  await page.click(`.menu [data-item="${item}"]`);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await addElement(page, 'text');
  const first = await savedProject(page);
  const savedFirst = first.id!;
  title = first.meta.name;
  const play = first.meta.plays[0]!;
  realKey = `auto:${(play as { md5: string }).md5}`;
  const stored = await invoke(page, 'projects.get', { id: savedFirst });
  if (stored.status !== 'ok') throw new Error('The first version is not saved');
  // Another play, whose beatmap is not in the library, with two versions, saved before the
  // newest version of this one.
  const other = {
    ...stored.meta,
    name: 'Neon cut',
    plays: [{ kind: 'auto' as const, md5: OTHER_MD5 }],
    title: 'Neon Harbor - Night Drive [Insane]',
    subtitle: 'Auto',
    createdAt: calendarNow(),
  };
  const neon = newProjectId();
  await invoke(page, 'projects.save', {
    id: neon,
    meta: other,
    project: stored.project,
    create: true,
  });
  await spacedBy(DISTINCT_TIME_MS);
  await invoke(page, 'projects.duplicate', {
    id: neon,
    name: 'Neon cut 2',
    copyId: newProjectId(),
  });
  await spacedBy(DISTINCT_TIME_MS);
  await invoke(page, 'projects.duplicate', {
    id: savedFirst,
    name: 'Highlights',
    copyId: newProjectId(),
  });
  await leaveToLibrary(page);
  await projectsTab();
});

afterAll(async () => {
  await launched?.close();
});

describe('the Projects tab', () => {
  it('groups the versions by play: the play saved last first, the newest version first', async () => {
    expect(await playKeys()).toEqual([realKey, `auto:${OTHER_MD5}`]);
    expect(await names(realKey)).toEqual(['Highlights', title]);
    expect(await names(`auto:${OTHER_MD5}`)).toEqual(['Neon cut 2', 'Neon cut']);
    expect(await page.textContent('#project-count')).toBe('4 versions · 2 replays');
    expect(await page.getAttribute(LIST, 'data-count')).toBe('4');
    // The newest of several versions is tagged, as the one the play opens.
    const tags = page.locator(`${LIST} [data-tag="last-edited"]`);
    expect(await tags.count()).toBe(2);
    expect(await group(realKey).locator('[data-tag="last-edited"]').count()).toBe(1);
    expect(
      await group(realKey)
        .locator('[data-project]', { hasText: 'Highlights' })
        .locator('[data-tag="last-edited"]')
        .count(),
    ).toBe(1);
    // The header says what the play is and how many versions it has.
    const head = await group(realKey).locator('.project-group__head').innerText();
    expect(head).toContain('Synthetic Artist - Synthetic Song');
    expect(head).toContain('2 versions');
    expect(head).toContain('Open · Highlights');
    await shot('groups');
  });

  it('cannot open a play whose beatmap is not in the library, and says so', async () => {
    const missing = group(`auto:${OTHER_MD5}`);
    expect(await missing.getAttribute('data-state')).toBe('missing');
    expect(await missing.locator('.badge').first().innerText()).toContain('Beatmap missing');
    expect(await missing.locator('[data-action="open-latest"]').isDisabled()).toBe(true);
    expect(await missing.locator('[data-action="open-version-menu"]').isDisabled()).toBe(true);
    for (const open of await missing.locator('[data-action="open-project"]').all()) {
      expect(await open.isDisabled()).toBe(true);
    }
    expect(await group(realKey).getAttribute('data-state')).toBe('ready');
  });

  it('opens the newest version with the split button, and another from its arrow', async () => {
    await group(realKey).locator('[data-action="open-latest"]').click();
    await inStudio();
    expect(await openName()).toBe('Highlights');
    await leaveToLibrary(page);
    // The library comes back on the same tab.
    await page.waitForSelector(`${LIST}[data-state="ready"]`);
    await group(realKey).locator('[data-action="open-version-menu"]').click();
    const items = page.locator('.menu [data-item="open-version"]');
    expect(await items.allInnerTexts()).toEqual([
      expect.stringMatching(/^Highlights\s+last edited$/),
      expect.stringContaining(title),
    ]);
    await shot('split-menu');
    await items.nth(1).click();
    await inStudio();
    expect(await openName()).toBe(title);
    await leaveToLibrary(page);
    await page.waitForSelector(`${LIST}[data-state="ready"]`);
  });

  it('folds a play and opens it again', async () => {
    const rows = group(realKey).locator('[data-project]').first();
    expect(await rows.isVisible()).toBe(true);
    await group(realKey).locator('[data-action="toggle-group"]').click();
    expect(await group(realKey).getAttribute('data-folded')).toBe('true');
    expect(await rows.isVisible()).toBe(false);
    // The other play is not folded with it.
    expect(await group(`auto:${OTHER_MD5}`).locator('[data-project]').first().isVisible()).toBe(
      true,
    );
    await group(realKey).locator('[data-action="toggle-group"]').click();
    expect(await rows.isVisible()).toBe(true);
  });

  it('has a menu of the version with its own item names, and no key hint that does nothing here', async () => {
    const row = page.locator(`${LIST} [data-project]`).first();
    await row.locator('[data-action="project-menu"]').click();
    const items = await page
      .locator('.menu [data-item]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-item')));
    expect(items).toEqual([
      'open-this-version',
      'rename-project',
      'copy-project',
      'export-project',
      'delete-project',
    ]);
    // The studio's F2 does nothing in the library: the item does not say it does.
    expect(await page.locator('.menu [data-item="rename-project"] .shortcut').count()).toBe(0);
    await page.keyboard.press('Escape');
  });

  it('saves a copy as the next numbered name, and the copy is the newest version', async () => {
    await rowMenu(title, 'copy-project');
    await page.waitForSelector(DIALOG);
    expect(await page.inputValue(`${DIALOG} [data-field="version-name"]`)).toBe(`${title} 2`);
    // The names of the play's versions are taken.
    await page.fill(`${DIALOG} [data-field="version-name"]`, 'highlights');
    expect(await page.textContent(`${DIALOG} [data-field="name-problem"]`)).toContain(
      'already a version of this replay',
    );
    expect(await page.isDisabled(`${DIALOG} [data-action="confirm"]`)).toBe(true);
    await page.fill(`${DIALOG} [data-field="version-name"]`, `${title} 2`);
    await shot('copy-dialog');
    await page.keyboard.press('Enter');
    await page.waitForSelector(DIALOG, { state: 'detached' });
    await page.waitForSelector('.toast:has-text("Saved a copy as")');
    await page.waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 3,
      `${LIST} [data-play="${realKey}"] [data-project]`,
    );
    expect(await names(realKey)).toEqual([`${title} 2`, 'Highlights', title]);
    const tagged = group(realKey).locator('[data-project]', { has: page.locator('[data-tag]') });
    expect(await tagged.locator('.project-row__name b').innerText()).toBe(`${title} 2`);
    // The original is as it was.
    expect(await names(`auto:${OTHER_MD5}`)).toEqual(['Neon cut 2', 'Neon cut']);
  });

  it('renames a version without changing which one is the newest', async () => {
    await rowMenu('Highlights', 'rename-project');
    await page.waitForSelector(DIALOG);
    expect(await page.inputValue(`${DIALOG} [data-field="version-name"]`)).toBe('Highlights');
    // Its own name is no clash; another version's is.
    await page.fill(`${DIALOG} [data-field="version-name"]`, title);
    expect(await page.textContent(`${DIALOG} [data-field="name-problem"]`)).toContain('already');
    await page.fill(`${DIALOG} [data-field="version-name"]`, 'Highlights v2');
    await page.keyboard.press('Enter');
    await page.waitForSelector(DIALOG, { state: 'detached' });
    await page.waitForFunction(
      (key) =>
        document
          .querySelector(`#project-list [data-play="${key}"]`)
          ?.textContent?.includes('Highlights v2'),
      realKey,
    );
    expect(await names(realKey)).toEqual([`${title} 2`, 'Highlights v2', title]);
    const tagged = group(realKey).locator('[data-project]', { has: page.locator('[data-tag]') });
    expect(await tagged.locator('.project-row__name b').innerText()).toBe(`${title} 2`);
  });

  it('keeps the versions that match the search, and the play opens the newest all the same', async () => {
    await page.fill('#library-search', 'highlights');
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.getAttribute('data-count') === '1',
      LIST,
    );
    expect(await playKeys()).toEqual([realKey]);
    expect(await names(realKey)).toEqual(['Highlights v2']);
    expect(await page.textContent('#project-count')).toBe('1 of 5 versions');
    // The play still opens the version saved last, which the search does not show.
    expect(await group(realKey).locator('[data-action="open-latest"]').innerText()).toContain(
      `Open · ${title} 2`,
    );
    await page.fill('#library-search', 'zzzz');
    await page.waitForSelector(`${LIST}[data-count="0"]`);
    expect(await page.locator('.project-empty').innerText()).toContain('No projects match');
    await page.fill('#library-search', '');
    await page.waitForSelector(`${LIST}[data-count="5"]`);
  });

  it('deletes a version into the trash and leaves the others', async () => {
    const before = await readdir(path.join(launched.dataDir, 'projects'));
    await rowMenu('Highlights v2', 'delete-project');
    await page.waitForSelector('dialog[data-dialog="confirm-delete"]');
    expect(await page.textContent('dialog[data-dialog="confirm-delete"]')).toContain(
      '‘Highlights v2’',
    );
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="confirm"]');
    await page.waitForSelector('.toast:has-text("“Highlights v2” moved to the trash.")');
    await page.waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 2,
      `${LIST} [data-play="${realKey}"] [data-project]`,
    );
    expect(await names(realKey)).toEqual([`${title} 2`, title]);
    expect(await readdir(path.join(launched.dataDir, 'projects'))).toHaveLength(before.length - 1);
    await shot('after-delete');
  });

  /** The row of a version in the play with this key. */
  const row = (key: string, index: number) => group(key).locator('[data-project]').nth(index);
  const count = (): Promise<string | null> => page.textContent('#project-count');

  it('selects versions with the mouse and the keys, without moving the list', async () => {
    const listTop = async (): Promise<number> => (await page.locator(LIST).boundingBox())!.y;
    const top = await listTop();
    await row(realKey, 0).locator('.project-row__title').click();
    expect(await count()).toBe('1 of 4 selected');
    expect(await listTop()).toBe(top);
    await row(realKey, 1)
      .locator('.project-row__title')
      .click({ modifiers: ['Control'] });
    expect(await count()).toBe('2 of 4 selected');
    expect(await group(realKey).locator('[data-group-check]').isChecked()).toBe(true);
    await page.keyboard.press('Shift+ArrowDown');
    expect(await row(`auto:${OTHER_MD5}`, 0).getAttribute('aria-selected')).toBe('true');
    expect(
      await row(`auto:${OTHER_MD5}`, 0).evaluate((node) => node === document.activeElement),
    ).toBe(true);
    await shot('selected');
    await page.keyboard.press('Control+a');
    expect(await count()).toBe('4 of 4 selected');
    await page.keyboard.press('Escape');
    expect(await count()).toBe('4 versions · 2 replays');
    expect(await listTop()).toBe(top);
  });

  it('exports the selected versions into one folder, over no file that is there', async () => {
    const folder = path.join(launched.dataDir, 'exported');
    await mkdir(folder);
    await writeFile(path.join(folder, 'Neon cut.ordproject'), 'mine');
    await answerImportDialog(launched.app, [folder]);
    await group(`auto:${OTHER_MD5}`).locator('[data-group-check]').click();
    await page.click('[data-action="export-selected"]');
    const dialog = 'dialog[data-dialog="export-projects"]';
    await page.waitForSelector(`${dialog} [data-action="export"]:not([disabled])`);
    await shot('export-several');
    await page.click(`${dialog} [data-action="export"]`);
    await page.waitForSelector('.toast:has-text("Exported 2 projects")');
    expect((await readdir(folder)).sort()).toEqual([
      'Neon cut (2).ordproject',
      'Neon cut 2.ordproject',
      'Neon cut.ordproject',
    ]);
  });

  it('deletes the selected versions together and leaves the others', async () => {
    // The two are still selected; the Del key works wherever the focus is on the tab.
    expect(await count()).toBe('2 of 4 selected');
    await page.keyboard.press('Delete');
    const dialog = 'dialog[data-dialog="confirm-delete"]';
    await page.waitForSelector(dialog);
    expect(await page.locator(`${dialog} [data-named] b`).allTextContents()).toEqual([
      'Neon cut 2',
      'Neon cut',
    ]);
    await shot('delete-several');
    await page.click(`${dialog} [data-action="confirm"]`);
    await page.waitForSelector(
      '.toast:has-text("“Neon cut 2” and “Neon cut” moved to the trash.")',
    );
    await page.waitForSelector(`${LIST}[data-count="2"]`);
    expect(await playKeys()).toEqual([realKey]);
    expect(await names(realKey)).toEqual([`${title} 2`, title]);
  });

  it('ticks or clears a row by a click on its name once several are ticked', async () => {
    const [first] = (await invoke(page, 'projects.list', {})).filter((each) => !each.damaged);
    for (const name of ['Cut 3', 'Cut 4', 'Cut 5', 'Cut 6']) {
      await invoke(page, 'projects.duplicate', { id: first!.id, name, copyId: newProjectId() });
    }
    await page.click('.tabs [data-tab="beatmaps"]');
    await projectsTab();
    await page.waitForSelector(`${LIST}[data-count="6"]`);
    for (const index of [0, 1, 2, 3, 4]) {
      await row(realKey, index).locator('[data-project-check]').click();
    }
    expect(await count()).toBe('5 of 6 selected');
    const sixth = row(realKey, 5);
    await sixth.locator('.project-row__name b').click();
    expect(await count()).toBe('6 of 6 selected');
    await sixth.locator('.project-row__name b').click();
    expect(await count()).toBe('5 of 6 selected');
    expect(await sixth.getAttribute('aria-selected')).toBe('false');
    const [area, last] = [(await page.locator(LIST).boundingBox())!, (await sixth.boundingBox())!];
    const below = last.y + last.height + 20;
    expect(below).toBeLessThan(area.y + area.height);
    await page.mouse.click(area.x + area.width / 2, below);
    expect(await count()).toBe('5 of 6 selected');
    await page.keyboard.press('Escape');
    expect(await count()).toBe('6 versions · 1 replay');
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
