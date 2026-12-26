// The versions of a play's project in the studio.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { flushSaves, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { addElement, openAutoStudio, playerJob } from './studio-elements.ts';
import { saveShot } from './shots.ts';
import { quietFor, untilValue } from './timing.ts';
import { leaveToLibrary } from './screen-report.ts';
import { expectWholeBar } from './top-bar.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 300;

let launched: LaunchedApp;
let page: Page;

const NAME = '[data-studio="project-name"]';
const DIALOG = 'dialog[data-dialog="version-name"]';
const FIELD = `${DIALOG} [data-field="version-name"]`;

async function shot(name: string, size?: { width: number; height: number }): Promise<void> {
  if (size !== undefined) await page.setViewportSize(size);
  await waitForStableLayout(page, ['.playback-stage .preview-canvas']);
  await saveShot(page, `project-versions-${name}`);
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

/** The ids of the clips of the open project that the user added (text, pictures and videos). */
const customElements = async (): Promise<string[]> =>
  elementClipsOf((await openProject()).project.timeline)
    .filter((clip) => ['text', 'image', 'video'].includes(clip.type))
    .map((clip) => clip.id);

/** Whether the stored project `stored` has the clip `id`. */
const hasClip = (stored: { project: unknown }, id: string): boolean =>
  elementClipsOf((stored.project as { timeline: EditTimeline }).timeline).some(
    (clip) => clip.id === id,
  );

/** Types `name` into the open name dialog. */
async function typeName(name: string): Promise<void> {
  await page.fill(FIELD, name);
}

/** The sentence told when the open version was written on another computer. */
const CHANGED_ELSEWHERE =
  /^“(.+)” was changed on another computer, so your changes are saved as a new version, “(.+)”\.$/;

/** Every notice the page has shown since it was opened, each once. */
const notices = (): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __seenNotices: string[] }).__seenNotices);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __seenNotices: string[] }).__seenNotices = seen;
    new MutationObserver(() => {
      for (const node of document.querySelectorAll('.toast .msg')) {
        const text = node.textContent ?? '';
        if (!seen.includes(text)) seen.push(text);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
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

/** The projects the library has files of. */
async function fileCount(): Promise<number> {
  await flushSaves(page);
  return (await invoke(page, 'projects.list', {})).length;
}

/** What an export of the play as it is would draw (its source and settings are the same each time). */
async function drawn(): Promise<Pick<ExportJob, 'look' | 'timeline'>> {
  const job = await playerJob(page);
  return { look: job.look, timeline: job.timeline };
}

/** Back to the library and into the play again, as a play that is opened afresh. */
async function reopen(): Promise<void> {
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
}

describe('when a project becomes a file', () => {
  let first: Pick<ExportJob, 'look' | 'timeline'>;

  it('leaves no file for a play that is only watched', async () => {
    expect(await fileCount()).toBe(0);
    // A look at the parts of the studio changes nothing either.
    await page.click('[data-tab="elements"]');
    expect(await fileCount()).toBe(0);
    first = await drawn();
    expect(first.timeline.video.length).toBeGreaterThan(0);
    expect(await fileCount()).toBe(0);
  });

  it('exports the same video when the play is opened again with no file', async () => {
    await reopen();
    expect(await fileCount()).toBe(0);
    expect(await drawn()).toEqual(first);
  });

  it('writes the project at the first change', async () => {
    if (!(await page.isVisible('.playback[data-studio]'))) await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const text = await addElement(page, 'text');
    const saved = await savedProjectWhen(page, (project) =>
      project.project.timeline.video.some((track) => track.clips.some((clip) => clip.id === text)),
    );
    expect(await fileCount()).toBe(1);
    // The default time line, and the clip of the added element on top of it.
    const clips = (project: { timeline: { video: { clips: unknown[] }[] } }): number =>
      project.timeline.video.reduce((sum, track) => sum + track.clips.length, 0);
    expect(clips(saved.project)).toBe(clips(first) + 1);
  });

  it('writes the project of a play not changed when it is exported as a file', async () => {
    const [stored] = await invoke(page, 'projects.list', {});
    await invoke(page, 'projects.delete', { id: stored!.id });
    expect(await fileCount()).toBe(0);
    await reopen();
    expect(await fileCount()).toBe(0);
    await page.click('#project-menu-button');
    await page.click('.menu [data-item="export-project"]');
    await page.waitForSelector('dialog[data-dialog="export-project"]');
    // The file is written as the dialog opens, a moment after it.
    await expect.poll(fileCount).toBe(1);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export-project"]', { state: 'detached' });
  });

  it('leaves the play as a draft with no file, for the tests of versions that follow', async () => {
    const [stored] = await invoke(page, 'projects.list', {});
    await invoke(page, 'projects.delete', { id: stored!.id });
    expect(await fileCount()).toBe(0);
    await reopen();
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector(NAME);
  });
});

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
    // The preview measures the mix on its own time: the copy is taken once the original's file
    // holds the measure, so that both can hold it.
    await untilValue(
      async () => {
        await page.evaluate(() => window.__ordTestFlush?.());
        return (await fileOf(firstId)).project as { loudness: unknown };
      },
      (project) => project.loudness !== null,
      { timeoutMs: 30_000 },
    );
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
    // The copy is the same project at that moment, the measure of the loudness included.
    const [first, second] = await Promise.all([fileOf(firstId), fileOf(secondId)]);
    expect(second.project).toEqual(first.project);
    expect(versions[0]!.meta!.plays).toEqual(versions[1]!.meta!.plays);
    expect(await chipState()).toBe('saved');
  });

  it('writes the changes that follow to the copy only', async () => {
    const before = (await customElements()).length;
    const added = await addElement(page, 'text');
    await savedProjectWhen(page, (found) =>
      found.project.timeline.video.some((track) => track.clips.some((clip) => clip.id === added)),
    );
    const [first, second] = await Promise.all([fileOf(firstId), fileOf(secondId)]);
    const idsOf = (stored: { project: unknown }) =>
      elementClipsOf((stored.project as { timeline: EditTimeline }).timeline).map(
        (clip) => clip.id,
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
    expect((await openProject()).project.timeline).toEqual(
      (first.project as { timeline: unknown }).timeline,
    );
    expect((await openProject()).project.timeline).not.toEqual(
      (second.project as { timeline: unknown }).timeline,
    );
    // The history is the other version's: there is nothing to undo here.
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector('.toast:has-text("Nothing to undo")');
    // The copy is as it was written, and coming back shows it again.
    await switchTo(secondId, `${title} 2`);
    expect((await openProject()).project.timeline).toEqual(
      (second.project as { timeline: unknown }).timeline,
    );
  });

  it('keeps a change that was waiting when another version is opened, in the version it was made in', async () => {
    // The change must still be waiting (not yet written by itself) when the other version is
    // opened, or nothing is tried: a try that was too slow is made again with another element.
    let added = '';
    for (let attempt = 0; attempt < 5 && added === ''; attempt++) {
      const element = await addElement(page, 'text');
      const waiting = !hasClip(await fileOf(secondId), element);
      if (waiting) {
        await switchTo(firstId, title);
        added = element;
      }
    }
    expect(added, 'a change still waiting to be written was caught').not.toBe('');
    const second = await fileOf(secondId);
    expect(hasClip(second, added)).toBe(true);
    expect(hasClip(await fileOf(firstId), added)).toBe(false);
    await switchTo(secondId, `${title} 2`);
  });

  it('opens the version edited last when the play is opened again', async () => {
    const versions = await listed();
    const last = versions[0]!.meta!.name;
    expect(last).toBe(`${title} 2`);
    await leaveToLibrary(page);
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

  it('keeps the time of a version when only a measure of its sound is written on opening it', async () => {
    await switchTo(secondId, `${title} 2`);
    // A version whose file has no measure of the loudness yet (made by a build that did not keep it).
    const stored = await fileOf(firstId);
    await invoke(page, 'projects.save', {
      id: firstId,
      meta: stored.meta,
      project: { ...(stored.project as object), loudness: null },
      create: false,
    });
    const before = (await listed()).find((entry) => entry.id === firstId)!;
    expect((await fileOf(firstId)).project).toMatchObject({ loudness: null });
    await switchTo(firstId, 'Rough cut');
    // The preview measures the mix once the version is open, and the page writes the measure.
    const measured = await untilValue(
      async () => {
        await page.evaluate(() => window.__ordTestFlush?.());
        return (await fileOf(firstId)).project as { loudness: unknown };
      },
      (project) => project.loudness !== null,
      { timeoutMs: 30_000 },
    );
    expect(measured.loudness).not.toBeNull();
    // Measuring is no edit: the file's time is the one it had.
    expect((await listed()).find((entry) => entry.id === firstId)!.modifiedAt).toBe(
      before.modifiedAt,
    );
    await switchTo(secondId, `${title} 2`);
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
    // A second dialog, if the keys opened one, would be there by now.
    await quietFor(QUIET_MS);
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
    // The notice is at the bottom of the page, where it is read to the end (the top bar's slot cuts it).
    const notice = page.locator('.toast-region .toast:has-text("This version was deleted")');
    await notice.waitFor();
    const message = notice.locator('.msg');
    // Nothing of it was waiting to be written, so there is nothing to keep but the next edit.
    expect(await message.innerText()).toBe(
      'This version was deleted. Your next edit saves it as a new version.',
    );
    expect(await message.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await page.locator('.toast-slot .toast').count()).toBe(0);
    expect(await page.locator(NAME).getAttribute('data-draft')).toBe('true');
    await shot('deleted-toast-1920');
    await shot('deleted-toast-1280', { width: 1280, height: 720 });
    await page.setViewportSize({ width: 1920, height: 1080 });
    // Nothing was lost: the studio still has the elements, and the next change makes a version.
    expect(await customElements()).toEqual(kept);
    expect((await listed()).map((entry) => entry.id)).not.toContain(open.id!);
    const added = await addElement(page, 'text');
    const saved = await savedProjectWhen(
      page,
      (found) => found.id !== null && found.id !== open.id,
    );
    expect(elementClipsOf(saved.project.timeline).map((clip) => clip.id)).toEqual(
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
      await expectWholeBar(page, `${size.width}`);
    }
  });

  it('saves the changes of a version deleted while one waited as a new version when the player is left', async () => {
    // The earlier notices are still up: this one is told from them.
    await page.evaluate(() => {
      for (const toast of document.querySelectorAll('.toast')) toast.remove();
    });
    const open = await openProject();
    const gone = open.id!;
    // The change must still be waiting when the file goes: a try that was too slow is made again.
    let added = '';
    for (let attempt = 0; attempt < 5 && added === ''; attempt++) {
      const element = await addElement(page, 'text');
      if (!hasClip(await fileOf(open.id!), element)) {
        await invoke(page, 'projects.delete', { id: open.id! });
        added = element;
      }
    }
    expect(added, 'a change still waiting to be written was caught').not.toBe('');
    // The write that finds the file gone says the changes are kept, for the next edit or for leaving.
    const notice = page.locator('.toast-region .toast:has-text("This version was deleted")');
    await notice.waitFor();
    expect(await notice.locator('.msg').innerText()).toMatch(
      /saved as a new version when you edit again or leave\.$/,
    );
    await page.waitForSelector('[data-studio="save-status"][data-state="draft"]');
    // Listed as it is, without having the page write what it holds (that would save them too).
    expect((await invoke(page, 'projects.list', {})).map((entry) => entry.id)).not.toContain(gone);
    // Read to the end at both sizes: it wraps at the bottom of the page.
    expect(
      await notice.locator('.msg').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await shot('lost-toast-1920', { width: 1920, height: 1080 });
    await shot('lost-toast-1280', { width: 1280, height: 720 });
    expect(
      await notice.locator('.msg').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await page.setViewportSize({ width: 1920, height: 1080 });
    // Leaving without another edit writes them.
    await leaveToLibrary(page);
    await expect
      .poll(
        async () =>
          (await invoke(page, 'projects.list', {})).filter((entry) => entry.id !== gone).length,
        { timeout: 10_000 },
      )
      .toBeGreaterThan(0);
    for (const entry of await invoke(page, 'projects.list', {})) {
      expect(entry.id).not.toBe(gone);
    }
    const found = await Promise.all(
      (await invoke(page, 'projects.list', {})).map((entry) => fileOf(entry.id)),
    );
    expect(found.some((stored) => hasClip(stored, added))).toBe(true);
  });

  it('keeps the edits as a new version when another computer wrote the open one', async () => {
    // Everything before, on this one computer alone, told nothing of another computer.
    expect((await notices()).filter((text) => CHANGED_ELSEWHERE.test(text))).toEqual([]);
    await page.evaluate(() => {
      for (const toast of document.querySelectorAll('.toast')) toast.remove();
    });
    await page.click('.tabs [data-tab="projects"]');
    await page.waitForSelector('#project-list[data-state="ready"]');
    await page.locator('#project-list [data-action="open-project"]').first().click();
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    if ((await page.locator('.playback[data-studio]').count()) === 0)
      await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await flushSaves(page);
    const open = await openProject();
    const name = await headerName();
    // The other computer's app saves the version with marks of its own, on the drive they
    // share. Read from the disk: asking the app for it would count as opening it to edit.
    const file = path.join(launched.dataDir, 'projects', `${open.id!}.json`);
    const mine = await readFile(file, 'utf8');
    const end = mine.indexOf('\n');
    const body = JSON.parse(mine.slice(end + 1, mine.lastIndexOf('}'))) as {
      inOut: { in: number | null; out: number | null };
    };
    const theirs = `${mine.slice(0, end + 1)}${JSON.stringify({ ...body, inOut: { in: 0, out: 500 } })}}\n`;
    await writeFile(file, theirs);
    const added = await addElement(page, 'text');
    const notice = page.locator('.toast-region .toast:has-text("was changed on another computer")');
    await notice.waitFor();
    const told = CHANGED_ELSEWHERE.exec(await notice.locator('.msg').innerText());
    expect(told?.[1]).toBe(name);
    const made = told![2]!;
    expect(made).not.toBe(name);
    await page.waitForFunction(
      (wanted) => document.querySelector('[data-studio="project-name"]')?.textContent === wanted,
      made,
    );
    const now = await openProject();
    expect(now.id).not.toBe(open.id);
    expect(await chipState()).toBe('saved');
    await openMenu();
    expect(await page.locator(`.version-menu [data-version="${now.id!}"]`).innerText()).toContain(
      made,
    );
    expect(await page.locator(`.version-menu [data-version="${open.id!}"]`).innerText()).toContain(
      name,
    );
    await page.keyboard.press('Escape');
    expect(hasClip(await fileOf(now.id!), added)).toBe(true);
    expect(await readFile(file, 'utf8')).toBe(theirs);
    // Read to the end at both sizes: it wraps at the bottom of the page.
    for (const size of ['1920', '1280'] as const) {
      if (size === '1280') await page.setViewportSize({ width: 1280, height: 720 });
      await shot(`changed-elsewhere-${size}`);
      expect(
        await notice.locator('.msg').evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    expect((await notices()).filter((text) => CHANGED_ELSEWHERE.test(text))).toHaveLength(1);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
