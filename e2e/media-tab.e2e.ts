// End-to-end check of the studio's Media tab: files of the library put in the project without
// copying them (Import from library…), a file taken out of the project with the elements and
// clips that use it (one step, Ctrl+Z brings everything back), and a file deleted from the library
// (the other project that uses it is told, the file counts as missing at once, Undo takes it back
// within a few seconds, and otherwise it goes to the trash, also when the studio is left at once).
// Deleted files go to a folder of the test (ORD_TEST_TRASH_DIR); on Windows (or with
// ORD_REAL_TRASH=1) one more test deletes a file of its own library into the system's trash.
// Screenshots go to test-results/e2e (and ORD_MEDIA_SHOTS).
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { newProjectId } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedProject } from './saved.ts';

let launched: LaunchedApp;
let page: Page;
let assets: string;
let trash: string;
/** The hash of each file of the test, by its name. */
const hashes = new Map<string, string>();

const sha = (name: string): string => hashes.get(name)!;
const row = (name: string): string => `[data-media="${sha(name)}"]`;

async function shot(name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, `media-${name}.png`) });
  const extra = process.env.ORD_MEDIA_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `media-${name}.png`) });
  }
}

/** Puts a picture of one colour in the library (not in the project). */
async function addToLibrary(name: string, colour: [number, number, number, number]): Promise<void> {
  const file = path.join(launched.tempDir, name);
  await writeFile(file, solidPng(48, 27, colour));
  await answerImportDialog(launched.app, [file]);
  const added = await invoke(page, 'dialog.pickAsset', { types: ['png'] });
  hashes.set(name, added!.sha256);
}

/** What the saved project says of the files: its layout, time line and media list, as text. */
async function contents(): Promise<string> {
  const { project } = await savedProject(page);
  return JSON.stringify({
    layout: project.layout,
    timeline: project.timeline,
    media: project.media,
  });
}

const mediaOf = async (): Promise<string[]> =>
  ((await savedProject(page)).project.media as { name: string }[]).map((asset) => asset.name);

/** The files in the test's trash, by their names in the library (the test trash prefixes a time). */
const inTrash = async (): Promise<string[]> =>
  (await readdir(trash).catch(() => [])).map((name) => name.replace(/^\d+-/, ''));
const inAssets = async (): Promise<string[]> =>
  (await readdir(assets)).filter((n) => !n.startsWith('.') && n.endsWith('.png'));

/** Waits for what `read` returns to be what `check` accepts, up to `timeoutMs`. */
async function until<T>(
  read: () => Promise<T>,
  check: (value: T) => boolean,
  timeoutMs = 12_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (check(value)) return value;
    if (Date.now() > deadline) throw new Error(`Never matched: ${JSON.stringify(value)}`);
    await page.waitForTimeout(100);
  }
}

/** Puts the files `names` of the library in the project with the import dialog. */
async function importFiles(...names: string[]): Promise<void> {
  await page.click('[data-media-import]');
  for (const name of names) await page.click(`[data-import="${sha(name)}"]`);
  await page.click('dialog[data-dialog="media-import"] [data-action="confirm"]');
  await page.waitForSelector('dialog[data-dialog="media-import"]', { state: 'detached' });
  for (const name of names) await page.waitForSelector(row(name));
}

/** Puts `name` on the timeline from its row (an element and its clips), and waits for the project to have them. */
async function putOnTimeline(name: string): Promise<void> {
  await page.hover(row(name));
  await page.click(`${row(name)} [data-media-use]`);
  await until(
    async () => (await savedProject(page)).project.layout.elements,
    (elements) => elements.some((element) => element.options.file === sha(name)),
  );
}

async function openMenu(name: string, item: string): Promise<void> {
  await page.click(`${row(name)} [data-media-menu]`);
  await page.click(`.menu [data-item="${item}"]`);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  assets = path.join(launched.dataDir, 'assets');
  trash = path.join(launched.tempDir, 'trash');
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await addToLibrary('spare.png', [10, 200, 10, 255]);
  await addToLibrary('shared.png', [40, 40, 200, 255]);
  await addToLibrary('logo.png', [200, 40, 40, 255]);
  // Another project that names shared.png in its media list.
  const here = await savedProject(page);
  await invoke(page, 'projects.save', {
    id: newProjectId(),
    meta: {
      ...here.meta,
      name: 'Other cut',
      plays: [{ kind: 'auto', md5: 'f'.repeat(32) }],
      mediaCount: 1,
    },
    project: { media: [{ sha256: sha('shared.png'), type: 'png', name: 'shared.png' }] },
    create: true,
  });
  // A project file whose header is damaged, which names shared.png all the same.
  await mkdir(path.join(launched.dataDir, 'projects'), { recursive: true });
  await writeFile(
    path.join(launched.dataDir, 'projects', 'cccccccccccc.json'),
    `broken ${sha('shared.png')}\n`,
  );
  await page.click('[data-tab="media"]');
}, 120_000);

afterAll(async () => {
  // Already closed when the real-trash test ran (only one Electron is open at a time).
  await launched?.close().catch(() => {});
});

describe('Import from library…', () => {
  it('lists every file of the library with where it is used, and adds the ones chosen without copying', async () => {
    const files = await inAssets();
    await page.click('[data-media-import]');
    await page.waitForSelector('dialog[data-dialog="media-import"][open] [data-import]');
    const spare = page.locator(`[data-import="${sha('spare.png')}"]`);
    expect(await spare.textContent()).toContain('Not used anywhere right now');
    expect(await page.locator(`[data-import="${sha('shared.png')}"]`).textContent()).toContain(
      'Used in 1 project',
    );
    // The search narrows the grid.
    await page.fill('[data-import-search]', 'logo');
    await page.waitForSelector(`[data-import="${sha('logo.png')}"]`);
    expect(await page.locator('[data-import]').count()).toBe(1);
    await page.fill('[data-import-search]', '');
    await page.waitForSelector(`[data-import="${sha('spare.png')}"]`);
    await shot('import');
    await spare.click();
    expect(await page.textContent('[data-import-count]')).toBe('1 selected');
    await page.click('dialog[data-dialog="media-import"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="media-import"]', { state: 'detached' });
    await page.waitForSelector(`${row('spare.png')}`);
    expect(await page.textContent(`${row('spare.png')} .studio-media__detail`)).toContain(
      'Not used yet',
    );
    expect(await mediaOf()).toEqual(['spare.png']);
    // The file is in the library once: nothing was copied.
    expect(await inAssets()).toEqual(files);
    // Already in the project: the card is ticked and cannot be changed.
    await page.click('[data-media-import]');
    await page.waitForSelector(`[data-import="${sha('spare.png')}"][data-in-project="true"]`);
    expect(await page.locator(`[data-import="${sha('spare.png')}"] input`).isDisabled()).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="media-import"]', { state: 'detached' });
    await shot('media');
  });

  it('is one step: Ctrl+Z takes the files out of the list again', async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+KeyZ');
    await until(mediaOf, (media) => media.length === 0);
    await page.waitForSelector(row('spare.png'), { state: 'detached' });
    await page.keyboard.press('Control+Shift+KeyZ');
    await until(mediaOf, (media) => media.length === 1);
  });
});

describe('Remove from project', () => {
  it('takes out a file nothing uses without asking, and Undo in the toast puts it back', async () => {
    await openMenu('spare.png', 'remove');
    await until(mediaOf, (media) => media.length === 0);
    expect(await page.locator('dialog[open]').count()).toBe(0);
    await page.click('[data-toast-action="undo"]');
    await until(mediaOf, (media) => media.includes('spare.png'));
    await page.waitForSelector(row('spare.png'));
  });

  it('tells the clips and elements that go with a file, and one Ctrl+Z brings them all back', async () => {
    await importFiles('logo.png');
    await putOnTimeline('logo.png');
    const before = await contents();
    const { project } = await savedProject(page);
    const element = project.layout.elements.find((e) => e.options.file === sha('logo.png'))!;
    const clips = project.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'element' && clip.elementId === element.id);
    expect(clips.length).toBeGreaterThan(0);
    await openMenu('logo.png', 'remove');
    await page.waitForSelector('dialog[data-dialog="media-remove"][open]');
    const dialog = await page.textContent('dialog[data-dialog="media-remove"]');
    expect(dialog).toContain(`${clips.length} clip${clips.length === 1 ? '' : 's'} · 1 element`);
    expect(await page.locator('[data-removal-list] li').count()).toBe(clips.length + 1);
    expect(dialog).toContain('The file stays in your library');
    await shot('remove');
    // Cancel changes nothing.
    await page.click('dialog[data-dialog="media-remove"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="media-remove"]', { state: 'detached' });
    expect(await contents()).toBe(before);
    // Delete on the selected row asks the same.
    await page.click(`${row('logo.png')} .studio-media__name`);
    await page.keyboard.press('Delete');
    await page.waitForSelector('dialog[data-dialog="media-remove"][open]');
    await page.click('dialog[data-dialog="media-remove"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="media-remove"]', { state: 'detached' });
    const after = await until(
      async () => (await savedProject(page)).project,
      (saved) => !saved.layout.elements.some((e) => e.id === element.id),
    );
    expect((after.media as { name: string }[]).some((asset) => asset.name === 'logo.png')).toBe(
      false,
    );
    expect(
      after.timeline.video
        .flatMap((track) => track.clips)
        .some((clip) => clip.kind === 'element' && clip.elementId === element.id),
    ).toBe(false);
    await page.waitForSelector(row('logo.png'), { state: 'detached' });
    // One step brings the file, the element and every clip back.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+KeyZ');
    await until(contents, (text) => text === before);
    await page.waitForSelector(row('logo.png'));
  });
});

describe('Delete file from library…', () => {
  it('names the other project, counts the file as missing at once, and Undo takes it back', async () => {
    await importFiles('shared.png');
    await putOnTimeline('shared.png');
    const files = await inAssets();
    await openMenu('shared.png', 'delete');
    await page.waitForSelector('dialog[data-dialog="media-delete"][open]');
    const dialog = (await page.textContent('dialog[data-dialog="media-delete"]'))!;
    expect(dialog).toContain('It is also used elsewhere');
    expect(await page.textContent('[data-users]')).toContain('Other cut');
    // A project file that could not be read names it too: the dialog says so.
    expect(await page.textContent('[data-unlisted]')).toContain('1 file that could not be read');
    expect(dialog).toContain('Affects 1 other project');
    expect(await page.locator('[data-also-remove]').isChecked()).toBe(false);
    await shot('delete');
    await page.click('dialog[data-dialog="media-delete"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="media-delete"]', { state: 'detached' });
    // Missing at once, though the file has not moved.
    await page.waitForSelector(`${row('shared.png')}[data-missing="true"]`);
    await page.waitForSelector('[data-clip][data-offline="true"]');
    expect(await page.textContent(`${row('shared.png')} .studio-media__offline`)).toContain(
      'system trash',
    );
    expect(await inAssets()).toEqual(files);
    expect(await inTrash()).toEqual([]);
    await shot('offline');
    // A file the library no longer has cannot be deleted from it again; it can still be taken out.
    await page.click(`${row('shared.png')} [data-media-menu]`);
    expect(await page.locator('.menu [data-item="delete"]').count()).toBe(0);
    expect(await page.locator('.menu [data-item="remove"]').count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.click('[data-toast-action="undo"]');
    await page.waitForSelector(`${row('shared.png')}[data-missing="false"]`);
    await page.waitForSelector('[data-clip][data-offline="true"]', { state: 'detached' });
    await page.waitForTimeout(7000);
    expect(await inAssets()).toEqual(files);
    expect(await inTrash()).toEqual([]);
  });

  it('moves the file to the trash once the time is up, and the project still shows it as missing', async () => {
    const before = await contents();
    await openMenu('shared.png', 'delete');
    await page.click('dialog[data-dialog="media-delete"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="media-delete"]', { state: 'detached' });
    await page.waitForSelector(`${row('shared.png')}[data-missing="true"]`);
    expect(await inTrash()).toEqual([]);
    expect(await until(inTrash, (names) => names.length > 0)).toEqual([`${sha('shared.png')}.png`]);
    expect(await inAssets()).not.toContain(`${sha('shared.png')}.png`);
    expect((await invoke(page, 'assets.list', {})).map((a) => a.name)).not.toContain('shared.png');
    // The project is as it was: only the file is gone.
    expect(await contents()).toBe(before);
    await page.waitForSelector(`${row('shared.png')}[data-missing="true"]`);
    // The other project still names it.
    const usage = await invoke(page, 'assets.usage', { sha256: [sha('shared.png')] });
    expect(usage[0]!.projects.map((p) => p.name)).toContain('Other cut');
  });

  it('can take the file out of this project too, which Ctrl+Z undoes but not the deletion', async () => {
    const before = await contents();
    await openMenu('logo.png', 'delete');
    await page.waitForSelector('dialog[data-dialog="media-delete"][open]');
    expect(await page.locator('[data-callout]').count()).toBe(0);
    await page.check('[data-also-remove]');
    await page.click('dialog[data-dialog="media-delete"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="media-delete"]', { state: 'detached' });
    await until(contents, (text) => text !== before);
    expect(await mediaOf()).not.toContain('logo.png');
    await until(inTrash, (names) => names.includes(`${sha('logo.png')}.png`));
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+KeyZ');
    await until(contents, (text) => text === before);
    // The project is back, the file is not.
    await page.waitForSelector(`${row('logo.png')}[data-missing="true"]`);
    expect(await inAssets()).not.toContain(`${sha('logo.png')}.png`);
  });

  it('moves a file to the trash at once when the studio is left', async () => {
    await openMenu('spare.png', 'delete');
    await page.click('dialog[data-dialog="media-delete"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="media-delete"]', { state: 'detached' });
    expect(await inTrash()).not.toContain(`${sha('spare.png')}.png`);
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !document.querySelector('.playback[data-studio]'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await until(inTrash, (names) => names.includes(`${sha('spare.png')}.png`), 4000);
  });
});

const realTrash = process.platform === 'win32' || process.env.ORD_REAL_TRASH === '1';

describe.skipIf(!realTrash)('the system’s trash', () => {
  it('takes a file of the test’s own library, and only that', async () => {
    // One Electron at a time: the one the other tests used goes before this one starts.
    await launched.close();
    const own = await launchApp(undefined, () => ({ ORD_TEST_TRASH_DIR: '' }));
    try {
      const file = path.join(own.tempDir, 'own-trash.png');
      await writeFile(file, solidPng(8, 8, [1, 2, 3, 255]));
      await answerImportDialog(own.app, [file]);
      const added = (await invoke(own.page, 'dialog.pickAsset', { types: ['png'] }))!;
      const folder = path.join(own.dataDir, 'assets');
      expect(await readdir(folder)).toContain(`${added.sha256}.png`);
      await invoke(own.page, 'assets.trash', { sha256: added.sha256 });
      expect((await readdir(folder)).filter((name) => name.endsWith('.png'))).toEqual([]);
      // Nothing went to a folder of the test: the system's trash has it.
      expect(await readdir(path.join(own.tempDir, 'trash')).catch(() => [])).toEqual([]);
      expect((await invoke(own.page, 'assets.list', {})).length).toBe(0);
    } finally {
      await own.close();
    }
  });
});
