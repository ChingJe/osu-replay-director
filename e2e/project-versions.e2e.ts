// End-to-end check of the versions of a play's project in the studio: a play with no file is an
// unsaved draft until its first change makes a version named for the play; Save as… (Ctrl+Shift+S)
// copies it under a name checked against the play's other versions and goes on in the copy; the
// header's menu switches between the versions (the open one's changes written first, the history
// started again); F2 renames without making the version the one opened by default; opening the
// play again opens the version edited last; a version deleted while open becomes a draft that
// keeps its changes. Screenshots go to test-results/e2e.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { addElement, openAutoStudio } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

const NAME = '[data-studio="project-name"]';
const DIALOG = 'dialog[data-dialog="version-name"]';
const FIELD = `${DIALOG} [data-field="version-name"]`;

async function shot(name: string, size?: { width: number; height: number }): Promise<void> {
  await mkdir(screenshotDir, { recursive: true });
  if (size !== undefined) await page.setViewportSize(size);
  await waitForStableLayout(page, ['.playback-stage .preview-canvas']);
  await page.screenshot({ path: path.join(screenshotDir, `project-versions-${name}.png`) });
}

const headerName = (): Promise<string> => page.locator(`${NAME} .studio-project__text`).innerText();
const chipState = (): Promise<string | undefined> =>
  page
    .locator('[data-studio="save-status"]')
    .evaluate((node) => (node as HTMLElement).dataset.state);

/** The project the page has open: its id, name and the project as the studio has it. */
async function openProject(): Promise<SavedProject> {
  return (await page.evaluate(() => window.__ordTestProject?.()))! as SavedProject;
}

/** The versions of the play the library holds, by name (the file's own, not the page's). */
async function listed() {
  await page.evaluate(() => window.__ordTestFlush?.());
  return (await invoke(page, 'projects.list', {})).filter((entry) => entry.meta !== null);
}

async function fileOf(id: string) {
  const stored = await invoke(page, 'projects.get', { id });
  if (stored.status !== 'ok') throw new Error(`No file for ${id}`);
  return stored;
}

/** Opens the header's menu. */
async function openMenu(): Promise<void> {
  await page.click(NAME);
  await page.waitForSelector('.version-menu');
}

/** Switches to the version `id` (named `name`) through the header's menu. */
async function switchTo(id: string, name: string): Promise<void> {
  await openMenu();
  await page.locator(`.version-menu [data-version="${id}"]`).click();
  await page.waitForFunction(
    (wanted) => document.querySelector('[data-studio="project-name"]')?.textContent === wanted,
    name,
  );
  expect((await openProject()).id).toBe(id);
}

/** The elements of the open project's layout that the user added. */
const customElements = async (): Promise<string[]> =>
  (await openProject()).project.layout.elements
    .map((element) => element.id)
    .filter((id) => id.startsWith('custom-'));

/** Types `name` into the open name dialog. */
async function typeName(name: string): Promise<void> {
  await page.fill(FIELD, name);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForSelector(NAME);
});

afterAll(async () => {
  await launched?.close();
});

let title = '';
let firstId = '';
let secondId = '';

describe('the versions of a play', () => {
  it('is an unsaved draft until the first change makes a version named for the play', async () => {
    expect(await chipState()).toBe('draft');
    expect(await listed()).toEqual([]);
    expect(await page.locator(NAME).getAttribute('data-draft')).toBe('true');
    title = await headerName();
    expect(title).toMatch(/Synthetic/);
    await shot('draft');
    await addElement(page, 'text');
    const saved = await savedProjectWhen(page, (found) => found.id !== null);
    firstId = saved.id!;
    expect((await listed()).map((entry) => entry.meta!.name)).toEqual([title]);
    expect(await headerName()).toBe(title);
    expect(await page.locator(NAME).getAttribute('data-draft')).toBe('false');
  });

  it('saves as a new version with the next number, and goes on in the copy', async () => {
    await page.keyboard.press('Control+Shift+KeyS');
    await page.waitForSelector(DIALOG);
    expect(await page.inputValue(FIELD)).toBe(`${title} 2`);
    await shot('saveas');
    // The name of the version that is open (any case) is refused as it is typed.
    await typeName(title.toUpperCase());
    expect(await page.textContent(`${DIALOG} [data-field="name-problem"]`)).toContain(
      'is already a version of this replay',
    );
    expect(await page.isDisabled(`${DIALOG} [data-action="confirm"]`)).toBe(true);
    await typeName('   ');
    expect(await page.textContent(`${DIALOG} [data-field="name-problem"]`)).toBe(
      'The name is empty.',
    );
    await typeName(`${title} 2`);
    expect(await page.textContent(`${DIALOG} [data-field="name-problem"]`)).toBe('');
    await page.keyboard.press('Enter');
    await page.waitForSelector(DIALOG, { state: 'detached' });
    await page.waitForFunction(
      (wanted) =>
        document.querySelector('[data-studio="project-name"]')?.textContent?.includes(wanted),
      `${title} 2`,
    );
    const versions = await listed();
    expect(versions.map((entry) => entry.meta!.name).sort()).toEqual([title, `${title} 2`].sort());
    secondId = versions.find((entry) => entry.meta!.name === `${title} 2`)!.id;
    expect(secondId).not.toBe(firstId);
    expect((await openProject()).id).toBe(secondId);
    // The copy is the same project at that moment.
    const [first, second] = await Promise.all([fileOf(firstId), fileOf(secondId)]);
    expect(second.project).toEqual(first.project);
    expect(versions[0]!.meta!.plays).toEqual(versions[1]!.meta!.plays);
    expect(await chipState()).toBe('saved');
  });

  it('writes the changes that follow to the copy only', async () => {
    const before = (await customElements()).length;
    const added = await addElement(page, 'text');
    await savedProjectWhen(page, (found) =>
      found.project.layout.elements.some((element) => element.id === added),
    );
    const [first, second] = await Promise.all([fileOf(firstId), fileOf(secondId)]);
    const idsOf = (stored: { project: unknown }) =>
      (stored.project as { layout: { elements: { id: string }[] } }).layout.elements.map(
        (element) => element.id,
      );
    expect(idsOf(first)).not.toContain(added);
    expect(idsOf(second)).toContain(added);
    expect(await customElements()).toHaveLength(before + 1);
  });

  it('switches versions from the header: the other one loads, and what was changed is kept', async () => {
    await openMenu();
    await shot('menu');
    const menu = await page.locator('.version-menu').innerText();
    expect(menu.toUpperCase()).toContain('VERSIONS · 2');
    expect(menu).toContain('Save as…');
    expect(menu).toContain('Ctrl+Shift+S');
    expect(menu).toContain('Rename…');
    expect(menu).toContain('F2');
    // The open version is ticked.
    expect(await page.locator('.version-menu [aria-selected="true"]').innerText()).toContain(
      `${title} 2`,
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector('.version-menu', { state: 'detached' });
    const second = await fileOf(secondId);
    await switchTo(firstId, title);
    // What the first version holds is what the studio shows: no element of the copy.
    const first = await fileOf(firstId);
    expect((await openProject()).project.layout).toEqual(
      (first.project as { layout: unknown }).layout,
    );
    expect((await openProject()).project.layout).not.toEqual(
      (second.project as { layout: unknown }).layout,
    );
    // The history is the other version's: there is nothing to undo here.
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector('.toast:has-text("Nothing to undo")');
    // The copy is as it was written, and coming back shows it again.
    await switchTo(secondId, `${title} 2`);
    expect((await openProject()).project.layout).toEqual(
      (second.project as { layout: unknown }).layout,
    );
  });

  it('keeps a change that was waiting when another version is opened, in the version it was made in', async () => {
    const added = await addElement(page, 'text');
    // Switched at once, before the change is written by itself.
    await switchTo(firstId, title);
    const second = await fileOf(secondId);
    expect(JSON.stringify(second.project)).toContain(added);
    expect(JSON.stringify((await fileOf(firstId)).project)).not.toContain(added);
    await switchTo(secondId, `${title} 2`);
  });

  it('opens the version edited last when the play is opened again', async () => {
    const versions = await listed();
    const last = versions[0]!.meta!.name;
    expect(last).toBe(`${title} 2`);
    await page.click('button:has-text("Library")');
    await page.waitForSelector('.library-top');
    // A search is left in the box (it keeps the beatmap, and would keep no project).
    await page.fill('#library-search', 'ar>=0');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    if ((await page.locator('.playback[data-studio]').count()) === 0)
      await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector(NAME);
    expect(await headerName()).toBe(last);
    expect((await openProject()).id).toBe(secondId);
  });

  it('renames with F2 without changing which version opens by default', async () => {
    const before = (await listed()).find((entry) => entry.id === firstId)!;
    await switchTo(firstId, title);
    await page.keyboard.press('F2');
    await page.waitForSelector(DIALOG);
    expect(await page.inputValue(FIELD)).toBe(title);
    await shot('rename');
    // Its own name is not a clash; the other version's is.
    await typeName(`${title} 2`);
    expect(await page.textContent(`${DIALOG} [data-field="name-problem"]`)).toContain('already');
    await typeName('Rough cut');
    await page.keyboard.press('Enter');
    await page.waitForSelector(DIALOG, { state: 'detached' });
    expect(await headerName()).toBe('Rough cut');
    const after = (await listed()).find((entry) => entry.id === firstId)!;
    expect(after.meta!.name).toBe('Rough cut');
    // Renaming is no edit: the file's time is the one it had, so the last edited version is the same.
    expect(after.modifiedAt).toBe(before.modifiedAt);
    expect((await listed())[0]!.id).toBe(secondId);
  });

  it('does not stack a second dialog when the key comes twice before the first has opened', async () => {
    // Two key presses in the same turn: the first dialog is not there yet when the second comes.
    await page.evaluate(() => {
      for (const code of ['KeyS', 'KeyS', 'F2']) {
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            code,
            ctrlKey: code === 'KeyS',
            shiftKey: code === 'KeyS',
            bubbles: true,
          }),
        );
      }
    });
    await page.waitForSelector(DIALOG);
    await page.waitForTimeout(300);
    expect(await page.locator(DIALOG).count()).toBe(1);
    expect(await page.locator('dialog[open]').count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.waitForSelector(DIALOG, { state: 'detached' });
  });

  it('shows the versions of the play in the library’s Projects tab', async () => {
    await openMenu();
    await page.click('.version-menu [data-item="show-projects"]');
    await page.waitForSelector('.library-top');
    await page.waitForSelector('.library-body[data-tab="projects"]');
    await page.waitForSelector('#project-list[data-state="ready"]');
    // The search left in the box does not hide the versions it was asked to show.
    expect(await page.inputValue('#library-search')).toBe('');
    expect(await page.locator('#project-list [data-project]').count()).toBe(2);
    await page.click('#play-button').catch(() => {});
  });

  it('turns a version deleted while it is open into a draft that keeps its changes', async () => {
    await page.click('.tabs [data-tab="projects"]');
    await page.waitForSelector('#project-list[data-state="ready"]');
    // Open the version edited last.
    await page.locator('#project-list [data-action="open-project"]').first().click();
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    if ((await page.locator('.playback[data-studio]').count()) === 0)
      await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const open = await openProject();
    const kept = await customElements();
    // Deleted behind the page's back (what the Projects tab of another window does).
    await invoke(page, 'projects.delete', { id: open.id! });
    await page.waitForSelector('[data-studio="save-status"][data-state="draft"]');
    await page.waitForSelector('.toast:has-text("This version was deleted")');
    expect(await page.locator(NAME).getAttribute('data-draft')).toBe('true');
    await shot('deleted');
    // Nothing was lost: the studio still has the elements, and the next change makes a version.
    expect(await customElements()).toEqual(kept);
    expect((await listed()).map((entry) => entry.id)).not.toContain(open.id!);
    const added = await addElement(page, 'text');
    const saved = await savedProjectWhen(
      page,
      (found) => found.id !== null && found.id !== open.id,
    );
    expect(saved.project.layout.elements.map((element) => element.id)).toEqual(
      expect.arrayContaining([...kept, added]),
    );
    expect((await listed()).map((entry) => entry.id)).toContain(saved.id!);
  });

  it('shows the header at the narrow window sizes', async () => {
    for (const size of [
      { width: 1536, height: 864 },
      { width: 1280, height: 720 },
    ]) {
      await shot(`header-${size.width}`, size);
      const box = await page.locator('.playback-top').evaluate((node) => ({
        over: node.scrollWidth > node.clientWidth + 1,
        name: (node.querySelector('[data-studio="project-name"]') as HTMLElement).clientWidth,
      }));
      expect(box.over, `${size.width}: the top bar overflows`).toBe(false);
      expect(box.name).toBeGreaterThan(20);
    }
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
