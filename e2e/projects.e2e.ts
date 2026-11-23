// End-to-end check of projects as files: a project is saved as a file of the library (the page's
// storage holds nothing), listed in the Projects tab, opened from it, exported to a .ordproject
// file, deleted into the trash, imported back (also over the one the library has, kept as a
// copy), and a failed save is told. Then a computer with nothing of its own points the app at
// the library folder and finds the projects and the portable settings there (and not the
// settings of the other computer). Screenshots go to test-results/e2e.
import { chmod, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, importFiles, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { newestStoredProject, savedPrefs, savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { addElement } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { waitForStableLayout } from './layout.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let library: string;
let exported: string;
let before: SavedProject;

const OSU_TEXT = syntheticOsuFile('click.wav');
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
] as const;

/** Screenshots of the page at both sizes (set before the interaction that leads to them). */
async function shot(name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await waitForStableLayout(page, ['body']);
    await saveShot(page, `projects-${name}-${size.width}`);
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await waitForStableLayout(page, ['body']);
}

/** Starts the app with the library in its default folder under the test's folder (not fixed). */
function startWithOwnLibrary(): Promise<LaunchedApp> {
  return launchApp(undefined, ({ tempDir }) => {
    const data = path.join(tempDir, 'xdg');
    return { ORD_DATA_DIR: '', XDG_DATA_HOME: data, LOCALAPPDATA: data };
  });
}

const dataPathOf = (app: LaunchedApp): string =>
  path.join(app.tempDir, 'xdg', 'osu-replay-director', 'library');

async function projectsTab(): Promise<void> {
  await page.click('.tabs [data-tab="projects"]');
  await page.waitForSelector('#project-list[data-state="ready"]');
}

/** Opens the studio of the project in the Projects tab's `index`-th row (the list's order). */
async function openRow(index: number): Promise<void> {
  await page.locator('#project-list [data-action="open-project"]').nth(index).click();
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  if ((await page.locator('.playback[data-studio]').count()) === 0)
    await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
}

async function backToLibrary(): Promise<void> {
  await page.click('button:has-text("Library")');
  await page.waitForSelector('.library-top');
}

/**
 * Makes the projects folder refuse the writes of the app. Elsewhere a folder without the write
 * permission does; on Windows a folder's permission bits mean nothing, and a file marked
 * read-only is what a replacement (the app writes a temporary file and renames it onto the
 * project's file) is refused for.
 */
async function blockWrites(folder: string): Promise<void> {
  if (process.platform !== 'win32') return chmod(folder, 0o555);
  for (const name of await readdir(folder)) await chmod(path.join(folder, name), 0o444);
}

/** Undoes {@link blockWrites}. */
async function allowWrites(folder: string): Promise<void> {
  if (process.platform !== 'win32') return chmod(folder, 0o755);
  for (const name of await readdir(folder)) await chmod(path.join(folder, name), 0o666);
}

const rows = (): Promise<number> => page.locator('#project-list [data-project]').count();

beforeAll(async () => {
  launched = await startWithOwnLibrary();
  page = launched.page;
  library = dataPathOf(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  await writeFile(
    set,
    makeZip([
      {
        name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
        data: OSU_TEXT,
      },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(replay, syntheticReplayFile(OSU_TEXT));
  expect((await importFiles(page, [set, replay])).ok).toBe(true);
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  exported = path.join(launched.tempDir, 'out', 'my-video.ordproject');
  await mkdir(path.dirname(exported), { recursive: true });
});

afterAll(async () => {
  await launched?.close();
});

describe('projects kept as files', () => {
  it('saves a project as a file of the library, and keeps the page’s storage empty', async () => {
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const text = await addElement(page, 'text');
    await savedProjectWhen(page, (saved) =>
      saved.project.timeline.video.some((track) => track.clips.some((clip) => clip.id === text)),
    );
    before = await savedProject(page);
    const files = await readdir(path.join(library, 'projects'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-z]{12}\.json$/);
    expect(files[0]).toBe(`${before.id}.json`);
    // The play is a fact the project keeps; the first version is named by the play's title.
    expect(before.meta.plays).toEqual([
      { kind: 'auto', md5: expect.stringMatching(/^[0-9a-f]{32}$/) },
    ]);
    expect(before.meta.name).toBe(before.meta.title);
    // The page's storage holds nothing of the application's.
    expect(
      await page.evaluate(() => [
        localStorage.getItem('ord.projects'),
        localStorage.getItem('ord.prefs'),
      ]),
    ).toEqual([null, null]);
  });

  it('keeps the project through a restart, lists it, and opens it from the list', async () => {
    await backToLibrary();
    launched = await launched.restart();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await projectsTab();
    expect(await rows()).toBe(1);
    // The play's header says whose play it is, and the version's row what it is called.
    const group = page.locator('#project-list [data-play]').first();
    expect(await group.textContent()).toContain('Synthetic Artist - Synthetic Song');
    expect(await group.textContent()).toContain('Auto');
    expect(await group.locator('[data-project]').first().textContent()).toContain(
      'Synthetic Artist - Synthetic Song',
    );
    await shot('list');
    await openRow(0);
    await page.waitForSelector(
      `[data-clip="${before.project.timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === 'element' && clip.type === 'text')!.id}"]`,
    );
    await backToLibrary();
    await projectsTab();
  });

  it('asks what to export, and writes the .ordproject file', async () => {
    await launched.app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: file,
      })) as typeof dialog.showSaveDialog;
    }, exported);
    await page.click('#project-list [data-action="project-menu"]');
    await page.click('.menu [data-item="export-project"]');
    await page.waitForSelector('dialog[data-dialog="export-project"]');
    // The beatmap set is not ticked to start with (the replay and the files are).
    expect(await page.isChecked('[data-field="include-beatmap-set"]')).toBe(false);
    await shot('export-dialog');
    await page.check('[data-field="include-beatmap-set"]');
    await page.click('dialog[data-dialog="export-project"] [data-action="export"]');
    await page.waitForSelector('.toast:has-text("Exported my-video.ordproject")');
    expect((await stat(exported)).size).toBeGreaterThan(1000);
    await page.waitForSelector('dialog[data-dialog="export-project"]', { state: 'detached' });
  });

  it('moves a deleted project to the trash, and imports it back unchanged', async () => {
    await page.click('#project-list [data-action="project-menu"]');
    await page.click('.menu [data-item="delete-project"]');
    await page.waitForSelector('dialog[data-dialog="confirm-delete"]');
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="confirm"]');
    await page.waitForSelector('#project-list[data-count="0"]');
    expect(await readdir(path.join(launched.tempDir, 'trash'))).toHaveLength(1);
    expect(await readdir(path.join(library, 'projects'))).toHaveLength(0);

    await answerImportDialog(launched.app, [exported]);
    await page.click('[data-action="import-project"]');
    await page.waitForSelector('dialog[data-dialog="import-project"]');
    expect(await page.textContent('dialog[data-dialog="import-project"]')).toContain(
      'Synthetic Artist - Synthetic Song',
    );
    await page.click('dialog[data-dialog="import-project"] [data-action="import"]');
    await page.waitForSelector('#project-list[data-count="1"]');
    // The import is a new project (another id), the same in everything else.
    const after = (await newestStoredProject(page))!;
    expect(after.id).toMatch(/^[0-9a-z]{12}$/);
    expect(after.id).not.toBe(before.id);
    expect(after.meta).toMatchObject({ name: before.meta.name, plays: before.meta.plays });
    expect(after.project.timeline).toEqual(before.project.timeline);
  });

  it('adds an imported project as a new version beside the library’s, under the next free name', async () => {
    await answerImportDialog(launched.app, [exported]);
    await page.click('[data-action="import-project"]');
    await page.waitForSelector('dialog[data-dialog="import-project"] [data-field="existing"]');
    expect(
      await page.textContent('dialog[data-dialog="import-project"] [data-field="existing"]'),
    ).toContain('1 version');
    await shot('import-conflict');
    await page.click('dialog[data-dialog="import-project"] [data-action="import"]');
    await page.waitForSelector('#project-list[data-count="2"]');
    const names = await page.locator('#project-list [data-project] b').allTextContents();
    expect(names.filter((name) => / 2$/.test(name))).toHaveLength(1);
    // Both are versions of the same play.
    const list = await invoke(page, 'projects.list', {});
    expect(list.map((entry) => entry.meta?.name).sort()).toEqual(
      [before.meta.name, `${before.meta.name} 2`].sort(),
    );
    expect(new Set(list.map((entry) => entry.id)).size).toBe(2);
    expect(list[0]!.meta!.plays).toEqual(list[1]!.meta!.plays);
  });

  it('says what is not saved for as long as it lasts, asks before leaving, and saves with a retry', async () => {
    await openRow(0);
    const folder = path.join(library, 'projects');
    await blockWrites(folder);
    try {
      const second = await addElement(page, 'text');
      // The mark shows, with the reason on it, and stays; no toast says it a second time.
      await page.waitForSelector('[data-save-indicator]:not([hidden])', { timeout: 10_000 });
      expect(await page.locator('.toast--error').count()).toBe(0);
      expect(await page.textContent('[data-save-indicator]')).toContain(
        'the library folder cannot be written',
      );
      await shot('save-failed');
      // Leaving the player asks: the changes would be left behind.
      await page.click('button:has-text("Library")');
      await page.waitForSelector('dialog[data-dialog="unsaved"]');
      await shot('unsaved-dialog');
      await page.click('dialog[data-dialog="unsaved"] [data-action="stay"]');
      await page.waitForSelector('.playback[data-state="ready"]');
      // Closing the window asks as well, and the window stays open when the user cancels. (With
      // nothing holding the close back the window would be gone and this would fail.)
      await launched.app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()
          .find((window) => window.isVisible())
          ?.close();
      });
      await page.waitForSelector('dialog[data-dialog="unsaved"]', { timeout: 20_000 });
      expect(await page.textContent('dialog[data-dialog="unsaved"]')).toContain('Quit anyway');
      await shot('quit-dialog');
      await page.click('dialog[data-dialog="unsaved"] [data-action="stay"]');
      await page.waitForSelector('dialog[data-dialog="unsaved"]', { state: 'detached' });
      expect(await page.locator('.playback[data-state="ready"]').count()).toBe(1);
      // Exporting would write the old file's version: refused.
      await allowWrites(folder);
      await page.click('[data-save-indicator]');
      await page.waitForSelector('[data-save-indicator]', { state: 'hidden' });
      await savedProjectWhen(page, (saved) => JSON.stringify(saved.project).includes(second));
    } finally {
      await allowWrites(folder);
    }
    await backToLibrary();
  });

  it('writes what was changed a moment before the window is closed', async () => {
    await projectsTab();
    await openRow(0);
    const text = await addElement(page, 'text');
    // Closed at once, as a user does: the page is asked to write before the window goes.
    const ended = launched.app.waitForEvent('close');
    await launched.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((window) => window.isVisible())
        ?.close();
    });
    await ended;
    launched = await launched.restart();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.waitForSelector('.library-top');
    await projectsTab();
    await openRow(0);
    await page.waitForSelector(`[data-clip="${text}"]`);
    await backToLibrary();
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors.filter((message) => !/could not be saved/.test(message))).toEqual(
      [],
    );
  });
});

describe('a computer with nothing of its own', () => {
  let other: LaunchedApp;

  it('finds the projects and the portable settings in an existing library folder, not the other computer’s settings', async () => {
    // The first computer's settings: the theme goes with the user, the volume stays here.
    await invoke(page, 'settings.writePortable', { settings: { appearance: { theme: 'b' } } });
    await invoke(page, 'settings.writeMachine', {
      settings: { volume: { master: 12, music: 34, effects: 56 } },
    });
    await launched.app.close();
    other = await startWithOwnLibrary();
    page = other.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(await page.getAttribute('html', 'data-theme')).toBe('c');
    expect(await rows()).toBe(0);

    await page.click('#settings-button');
    await page.click('[data-category="library"]');
    await answerImportDialog(other.app, [library]);
    await page.click('[data-action="use-library-folder"]');
    await page.waitForSelector('dialog[data-dialog="use-library"]');
    expect(await page.textContent('dialog[data-dialog="use-library"]')).toContain('2 projects');
    await shot('use-library');
    await page.click('dialog[data-dialog="use-library"] [data-action="use-library"]');
    // The page reloads onto the library it was pointed at.
    await page.waitForSelector('#beatmap-sets[data-count="1"]', { timeout: 60_000 });
    await projectsTab();
    expect(await rows()).toBe(2);
    expect(await page.getAttribute('html', 'data-theme')).toBe('b');
    const prefs = await savedPrefs(page);
    // Nothing of the other computer's volume came along: this computer has stored none.
    expect(prefs.volume).toBeUndefined();
    expect((await invoke(page, 'library.location', {})).path).toBe(library);
    // Open one: the beatmap is the library's.
    await openRow(0);
    expect(other.consoleErrors).toEqual([]);
    await other.close();
  });

  it('refuses a folder that is not a library', async () => {
    const third = await startWithOwnLibrary();
    page = third.page;
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    const plain = path.join(third.tempDir, 'plain');
    await mkdir(plain);
    await page.click('#settings-button');
    await page.click('[data-category="library"]');
    await answerImportDialog(third.app, [plain]);
    await page.click('[data-action="use-library-folder"]');
    await page.waitForSelector('.toast--error:has-text("not a library")');
    expect(await page.$('dialog[data-dialog="use-library"]')).toBeNull();
    expect((await invoke(page, 'library.location', {})).path).toBe(dataPathOf(third));
    await third.close();
  });
});
