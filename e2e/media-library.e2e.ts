// The media library window. Linked originals are real files: their bytes and time are checked
// after every action.
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { newProjectId } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import {
  TINY_PNG,
  TINY_PNG_SHA256,
  layoutPresetWithAsset,
} from '../test-support/layout-presets.ts';
import { solidPng } from '../test-support/images.ts';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { calendarNow, untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import {
  LIBRARY,
  closeLibrary,
  libraryAction,
  libraryFile,
  openLibraryFromMedia,
  selectFiles,
} from './library-window.ts';
import { PANEL, closeOpenDialogs, confirmImportPanel, openImportPanel } from './media-panel.ts';
import { savedProject } from './saved.ts';
import { waitForStableLayout } from './layout.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;
let trash: string;
/** The key of each file of the test, by its name. */
const keys = new Map<string, string>();
/** Where the linked originals are, by name. */
const originals = new Map<string, string>();

const key = (name: string): string => keys.get(name)!;
const status = (): Promise<string> => page.locator(`${LIBRARY} [data-library-status]`).innerText();
const shot = (name: string): Promise<unknown> =>
  saveShot(page.locator(LIBRARY), `media-library-${name}`);

/** The bytes and modification time of a linked original: what no action may change. */
async function stateOf(name: string): Promise<{ bytes: string; mtimeMs: number }> {
  const file = originals.get(name)!;
  return { bytes: (await readFile(file)).toString('base64'), mtimeMs: (await stat(file)).mtimeMs };
}
const before = new Map<string, { bytes: string; mtimeMs: number }>();
/** Every linked original is still there, byte for byte and with its time. */
async function originalsIntact(): Promise<void> {
  for (const name of originals.keys()) expect(await stateOf(name)).toEqual(before.get(name));
}

const inTrash = async (): Promise<string[]> =>
  (await readdir(trash).catch(() => [])).map((name) => name.replace(/^\d+-/, ''));

/** Puts a picture in the library (not in the project). */
async function addPicture(name: string, colour: [number, number, number, number]): Promise<void> {
  const file = path.join(launched.tempDir, name);
  await writeFile(file, solidPng(48, 27, colour));
  await answerImportDialog(launched.app, [file]);
  keys.set(name, (await invoke(page, 'dialog.pickAsset', { types: ['png'] }))!.sha256);
}

/** Links the sample video as `name`, leaving the original where it is. */
async function linkVideo(name: string): Promise<void> {
  const file = path.join(launched.tempDir, 'captures', name);
  await copyFile(path.join(LOCAL_DIR, 'media-samples', 'aac-48k.mp4'), file);
  const then = new Date(calendarNow() - 60_000);
  await utimes(file, then, then);
  originals.set(name, file);
  before.set(name, await stateOf(name));
  await openImportPanel(launched, [file]);
  await page.locator(`${PANEL} [data-store="link"]`).check();
  await confirmImportPanel(page);
  const info = await untilValue(
    async () => (await invoke(page, 'assets.list', {})).find((asset) => asset.name === name),
    (found) => found !== undefined,
    { timeoutMs: 20_000 },
  );
  keys.set(name, info!.sha256);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  trash = path.join(launched.tempDir, 'trash');
  await mkdir(path.join(launched.tempDir, 'captures'), { recursive: true });
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
  await addPicture('spare.png', [10, 200, 10, 255]);
  await addPicture('used.png', [40, 40, 200, 255]);
  await addPicture('old.png', [200, 200, 40, 255]);
  // The logo is the file a layout preset packs; another project names it and used.png too.
  await writeFile(path.join(launched.tempDir, 'logo.png'), TINY_PNG);
  await answerImportDialog(launched.app, [path.join(launched.tempDir, 'logo.png')]);
  keys.set('logo.png', (await invoke(page, 'dialog.pickAsset', { types: ['png'] }))!.sha256);
  expect(key('logo.png')).toBe(TINY_PNG_SHA256);
  await invoke(page, 'layoutPresets.save', {
    id: null,
    layoutPreset: layoutPresetWithAsset(TINY_PNG, TINY_PNG_SHA256),
  });
  const here = await savedProject(page);
  await invoke(page, 'projects.save', {
    id: newProjectId(),
    meta: {
      ...here.meta,
      name: 'Other cut',
      plays: [{ kind: 'auto', md5: 'f'.repeat(32) }],
      mediaCount: 2,
    },
    project: {
      media: [
        { sha256: key('used.png'), type: 'png', name: 'used.png' },
        { sha256: key('logo.png'), type: 'png', name: 'logo.png' },
      ],
    },
    create: true,
  });
  // Old enough not to count as just added (the unused files kept for the first minutes).
  const long = new Date(calendarNow() - 60 * 60 * 1000);
  for (const name of ['old.png', 'spare.png']) {
    const file = (await readdir(path.join(launched.dataDir, 'assets'))).find((entry) =>
      entry.startsWith(key(name)),
    )!;
    await utimes(path.join(launched.dataDir, 'assets', file), long, long);
  }
}, 120_000);

afterEach(async () => {
  if (page) await closeOpenDialogs(page).catch(() => undefined);
});

afterAll(async () => {
  await launched?.close().catch(() => {});
});

/** Opens the window again when the test before closed it (dialogs are closed between tests). */
async function ensureOpen(): Promise<void> {
  if ((await page.locator(`${LIBRARY}[open]`).count()) === 0) await openLibraryFromMedia(page);
}

describeWithLocalData('the media library window', [LOCAL_FILES.mediaSampleManifest], () => {
  it('lists every file with its kind, who uses it and what it takes', async () => {
    await linkVideo('recording.mp4');
    await linkVideo('second.mp4');
    await openLibraryFromMedia(page);
    for (const name of [
      'spare.png',
      'used.png',
      'logo.png',
      'old.png',
      'recording.mp4',
      'second.mp4',
    ]) {
      await page.waitForSelector(libraryFile(key(name)));
    }
    const text = async (name: string): Promise<string> =>
      (await page.locator(libraryFile(key(name))).innerText()).replace(/\s+/g, ' ');
    expect(await text('spare.png')).toContain('Unused');
    expect(await text('used.png')).toContain('1 project');
    expect(await text('logo.png')).toContain('1 project · 1 layout preset');
    expect(await text('recording.mp4')).toContain('Video');
    expect(await page.getAttribute(libraryFile(key('recording.mp4')), 'data-storage')).toBe(
      'linked',
    );
    expect(await page.getAttribute(libraryFile(key('spare.png')), 'data-storage')).toBe('copied');
    expect(await page.textContent(`${LIBRARY} [data-library-totals]`)).toMatch(/6 files · /);
    // A real length and the file's own size, also for a link, which the library does not hold.
    const linked = (await invoke(page, 'assets.list', {})).find((a) => a.name === 'recording.mp4')!;
    const cell = (name: string, part: string): Promise<string> =>
      page.locator(`${libraryFile(key(name))} [data-library-${part}]`).innerText();
    const seconds = linked.durationMs! / 1000;
    expect(linked.durationMs).toBeGreaterThan(0);
    expect(await cell('recording.mp4', 'length')).toBe(
      seconds < 60
        ? `${seconds.toFixed(1)} s`
        : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`,
    );
    const shown = await cell('recording.mp4', 'size');
    const [amount, unit] = shown.split(' ') as [string, string];
    expect(unit).toMatch(/^(KB|MB)$/);
    const size = (await stat(originals.get('recording.mp4')!)).size;
    expect(Number(amount) * (unit === 'KB' ? 1024 : 1024 * 1024)).toBeGreaterThan(size * 0.9);
    expect(Number(amount) * (unit === 'KB' ? 1024 : 1024 * 1024)).toBeLessThan(size * 1.1);
    expect(
      await page.getAttribute(
        `${libraryFile(key('recording.mp4'))} [data-library-size]`,
        'data-tip',
      ),
    ).toBe('Linked · not in the library');
    expect(
      await page.getAttribute(`${libraryFile(key('spare.png'))} [data-library-size]`, 'data-tip'),
    ).toBeNull();
    await shot('list');
    // Sorted by size, largest first; again, smallest first.
    await page.click(`${LIBRARY} [data-library-sort="size"]`);
    expect(await page.getAttribute(`${LIBRARY} [data-library-sort="size"]`, 'aria-sort')).toBe(
      'descending',
    );
    await page.click(`${LIBRARY} [data-library-sort="size"]`);
    expect(await page.getAttribute(`${LIBRARY} [data-library-sort="size"]`, 'aria-sort')).toBe(
      'ascending',
    );
    // The kind filter and the search narrow the list.
    await page.click(`${LIBRARY} [data-segmented="library-filter"] [data-value="video"]`);
    expect(await page.locator(`${LIBRARY} [data-library-file]`).count()).toBe(2);
    await page.click(`${LIBRARY} [data-segmented="library-filter"] [data-value="all"]`);
    await page.fill(`${LIBRARY} [data-library-search]`, 'logo');
    expect(await page.locator(`${LIBRARY} [data-library-file]`).count()).toBe(1);
    await page.fill(`${LIBRARY} [data-library-search]`, '');
    await originalsIntact();
  });

  it('adds a file to the project by double-click, copying nothing', async () => {
    await ensureOpen();
    const files = (await invoke(page, 'assets.list', {})).length;
    await page.dblclick(libraryFile(key('spare.png')));
    await untilValue(
      async () =>
        ((await savedProject(page)).project.media as { name: string }[]).map((m) => m.name),
      (media) => media.includes('spare.png'),
    );
    expect(await status()).toContain('Added 1 file to the project');
    expect((await invoke(page, 'assets.list', {})).length).toBe(files);
    await originalsIntact();
  });

  it('has a check box on every row that is the selection itself, as Ctrl+click and Shift+click are', async () => {
    await ensureOpen();
    const all = `${LIBRARY} input[data-library-all]`;
    const box = (name: string): string => `${libraryFile(key(name))} input[data-library-check]`;
    const order = (): Promise<string[]> =>
      page.$$eval(`${LIBRARY} [data-library-file]`, (rows) =>
        rows.map((row) => row.getAttribute('data-library-file')!),
      );
    /** Keys whose box is ticked, in list order; every one of them is a selected row and the other way round. */
    const ticked = async (): Promise<string[]> => {
      const boxes = await page.$$eval(`${LIBRARY} [data-library-file]`, (rows) =>
        rows.map((row) => ({
          key: row.getAttribute('data-library-file')!,
          ticked: row.querySelector<HTMLInputElement>('input[data-library-check]')!.checked,
          selected: row.classList.contains('is-selected'),
        })),
      );
      for (const entry of boxes) expect(entry.ticked).toBe(entry.selected);
      return boxes.filter((entry) => entry.ticked).map((entry) => entry.key);
    };
    const header = (): Promise<{ checked: boolean; indeterminate: boolean }> =>
      page.$eval(all, (input: HTMLInputElement) => ({
        checked: input.checked,
        indeterminate: input.indeterminate,
      }));
    expect(await ticked()).toEqual([]);
    expect(await header()).toEqual({ checked: false, indeterminate: false });
    // It stands over the boxes of the rows.
    const middle = async (selector: string): Promise<number> => {
      const place = (await page.locator(selector).boundingBox())!;
      return place.x + place.width / 2;
    };
    expect(await middle(all)).toBeCloseTo(await middle(box('spare.png')), 1);
    // A box ticks its row; the header shows some.
    await page.click(box('spare.png'));
    expect(await ticked()).toEqual([key('spare.png')]);
    expect(await header()).toEqual({ checked: false, indeterminate: true });
    // Ctrl+click on another row ticks its box too, and again clears it.
    await page.click(libraryFile(key('used.png')), { modifiers: ['Control'] });
    expect(new Set(await ticked())).toEqual(new Set([key('spare.png'), key('used.png')]));
    await page.click(libraryFile(key('used.png')), { modifiers: ['Control'] });
    expect(await ticked()).toEqual([key('spare.png')]);
    // A plain click on a row selects only it while no more than one is selected.
    await page.click(libraryFile(key('used.png')));
    expect(await ticked()).toEqual([key('used.png')]);
    // Shift+click ticks the rows between the last click and this one.
    const rows = await order();
    const [from, to] = [rows.indexOf(key('used.png')), rows.indexOf(key('recording.mp4'))].sort(
      (a, b) => a - b,
    ) as [number, number];
    await page.click(libraryFile(key('recording.mp4')), { modifiers: ['Shift'] });
    expect(await ticked()).toEqual(rows.slice(from, to + 1));
    // Space ticks or clears the row last clicked.
    await page.keyboard.press('Space');
    expect(await ticked()).not.toContain(key('recording.mp4'));
    await page.keyboard.press('Space');
    expect(await ticked()).toContain(key('recording.mp4'));
    // The header ticks every row shown, then clears them.
    await page.click(all);
    expect(await ticked()).toEqual(rows);
    expect(await header()).toEqual({ checked: true, indeterminate: false });
    expect(await page.textContent(`${LIBRARY} [data-library-totals]`)).toContain(
      `${rows.length} selected`,
    );
    await shot('checkboxes');
    await page.click(all);
    expect(await ticked()).toEqual([]);
    // A filter limits what the header covers.
    await page.click(`${LIBRARY} [data-segmented="library-filter"] [data-value="video"]`);
    await page.click(all);
    expect((await ticked()).length).toBe(2);
    await page.click(`${LIBRARY} [data-segmented="library-filter"] [data-value="all"]`);
    expect(await header()).toEqual({ checked: false, indeterminate: true });
    await page.click(all);
    await page.click(all);
    expect(await ticked()).toEqual([]);
    // With several ticked a click on a row does what its box does.
    const sixth = rows.at(-1)!;
    const five = rows.slice(0, 5);
    await selectFiles(page, five);
    const name = page.locator(`${libraryFile(sixth)} .library__name`);
    await name.click();
    expect(await ticked()).toEqual(rows);
    await name.click();
    expect(await ticked()).toEqual(five);
    const list = page.locator(`${LIBRARY} [data-library-list]`);
    const [area, last] = [(await list.boundingBox())!, (await name.boundingBox())!];
    const below = last.y + last.height + 20;
    expect(below).toBeLessThan(area.y + area.height);
    await page.mouse.click(area.x + area.width / 2, below);
    expect(await ticked()).toEqual(five);
    // Clear takes them all away, and nothing moves as it comes and goes, also in a small window.
    const clear = page.locator(`${LIBRARY} [data-action="clear-selection"]`);
    const places = (): Promise<unknown> =>
      page.$$eval(
        `${LIBRARY} [data-library-action], ${LIBRARY} [data-action="cancel"], ${LIBRARY} .dialog__foot`,
        (nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as unknown),
      );
    for (const width of [1600, 1280, 800]) {
      await page.setViewportSize({ width, height: 1000 });
      await waitForStableLayout(page, [LIBRARY]);
      await selectFiles(page, five);
      expect(await clear.isVisible()).toBe(true);
      const shown = await places();
      await shot(`clear-${width}`);
      await clear.click();
      expect(await clear.isVisible()).toBe(false);
      expect(await places()).toEqual(shown);
      expect(await ticked()).toEqual([]);
      expect(await list.evaluate((node) => node === document.activeElement)).toBe(true);
    }
    await page.setViewportSize({ width: 1600, height: 1000 });
    // Esc closes the window.
    await selectFiles(page, five);
    await page.keyboard.press('Escape');
    await page.waitForSelector(LIBRARY, { state: 'detached' });
    await originalsIntact();
  });

  it('is worked with the keyboard as the other lists are', async () => {
    await ensureOpen();
    const rows = await page.$$eval(`${LIBRARY} [data-library-file]`, (all) =>
      all.map((row) => row.getAttribute('data-library-file')!),
    );
    const state = (): Promise<{ at: string | null; selected: string[]; stops: number }> =>
      page.evaluate((list) => {
        const all = [...document.querySelectorAll<HTMLElement>(`${list} [data-library-file]`)];
        return {
          at: document.activeElement?.getAttribute('data-library-file') ?? null,
          selected: all
            .filter((row) => row.classList.contains('is-selected'))
            .map((row) => row.dataset.libraryFile!),
          stops: all.filter((row) => row.tabIndex === 0).length,
        };
      }, LIBRARY);
    const press = async (key: string): ReturnType<typeof state> => {
      await page.keyboard.press(key);
      return state();
    };
    await page.click(libraryFile(rows[0]!));
    expect(await press('ArrowUp')).toEqual({ at: rows[0], selected: [rows[0]], stops: 1 });
    expect(await press('ArrowDown')).toEqual({ at: rows[1], selected: [rows[1]], stops: 1 });
    await shot('keyboard');
    expect(await press('Shift+ArrowDown')).toMatchObject({
      at: rows[2],
      selected: rows.slice(1, 3),
    });
    // Ctrl goes on without selecting; Space ticks the row it is on, and clears it.
    expect(await press('Control+ArrowDown')).toMatchObject({
      at: rows[3],
      selected: rows.slice(1, 3),
    });
    expect((await press('Space')).selected).toEqual(rows.slice(1, 4));
    expect((await press('Space')).selected).toEqual(rows.slice(1, 3));
    // Another order draws the rows again: the focus stays on its file.
    await page.click(`${LIBRARY} [data-library-sort="name"]`);
    await page.focus(libraryFile(rows[3]!));
    await page.locator(`${LIBRARY} [data-library-sort="last"]`).dispatchEvent('mousedown');
    expect(await state()).toMatchObject({ at: rows[3], stops: 1 });
    await selectFiles(page, [rows[0]!]);
    await page.keyboard.press('Space');
    expect((await state()).selected).toEqual([]);
  });

  it('acts on a mixed selection only on the files it fits and says how many it skipped', async () => {
    await ensureOpen();
    await selectFiles(page, [key('recording.mp4'), key('old.png'), key('spare.png')]);
    // Delete fits the two copies, not the link.
    expect(await page.getAttribute(libraryAction('delete'), 'data-tip')).toBe(
      'Applies to 2 of the 3 selected',
    );
    expect(await page.getAttribute(libraryAction('unlink'), 'data-tip')).toBe(
      'Applies to 1 of the 3 selected',
    );
    // Copying a linked file into the library does not apply to the pictures.
    expect(await page.getAttribute(libraryAction('copy'), 'aria-disabled')).toBe('false');
    await shot('mixed-selection');
    await page.click(libraryAction('delete'));
    await page.waitForSelector('dialog[data-dialog="library-remove"][open]');
    const items = await page.locator('dialog[data-dialog="library-remove"] h3').innerText();
    expect(items).toBe('Delete 2 files from the library?');
    // Cancelled: nothing moves.
    await page.click('dialog[data-dialog="library-remove"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="library-remove"]', { state: 'detached' });
    expect(await inTrash()).toEqual([]);
    expect((await invoke(page, 'assets.list', {})).map((a) => a.name)).toContain('old.png');
    await originalsIntact();
  });

  it('lists the projects and layout presets that use a file before deleting it', async () => {
    await ensureOpen();
    await selectFiles(page, [key('logo.png')]);
    await page.click(libraryAction('delete'));
    await page.waitForSelector('dialog[data-dialog="library-remove"][open] [data-users]');
    const users = (
      await page.locator('dialog[data-dialog="library-remove"] [data-user]').allInnerTexts()
    ).join('\n');
    expect(users).toContain('Other cut');
    expect(users).toContain('Look with a logo');
    expect(await page.locator('dialog[data-dialog="library-remove"] [data-warning]').count()).toBe(
      1,
    );
    await saveShot(page, 'media-library-confirm-delete-used');
    // Cancelled: the file stays.
    await page.click('dialog[data-dialog="library-remove"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="library-remove"]', { state: 'detached' });
    expect(await inTrash()).toEqual([]);
    // Confirmed: the file goes to the trash and leaves the list; the originals are untouched.
    await page.click(libraryAction('delete'));
    await page.click('dialog[data-dialog="library-remove"] [data-action="confirm"]');
    await page.waitForSelector(libraryFile(key('logo.png')), { state: 'detached' });
    expect(await inTrash()).toHaveLength(1);
    // The row leaves the list a moment before the status line says what was done.
    await untilValue(status, (text) => /Moved 1 file \(.*\) to the trash/.test(text));
    await originalsIntact();
  });

  it('shows an offline original, which cannot be added, and relinks it', async () => {
    await ensureOpen();
    const file = originals.get('second.mp4')!;
    const away = `${file}.away`;
    await rename(file, away);
    await untilValue(
      async () => {
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        return page.getAttribute(libraryFile(key('second.mp4')), 'data-offline');
      },
      (offline) => offline === 'true',
      { timeoutMs: 20_000, intervalMs: 300 },
    );
    expect(
      await page.locator(`${libraryFile(key('second.mp4'))} [data-library-relink]`).count(),
    ).toBe(1);
    await page.click(libraryFile(key('second.mp4')));
    expect(await page.getAttribute(libraryAction('add'), 'aria-disabled')).toBe('true');
    expect(await page.getAttribute(libraryAction('add'), 'data-tip')).toBe(
      'Offline files cannot be added',
    );
    await shot('offline');
    await rename(away, file);
    await untilValue(
      async () => {
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        return page.getAttribute(libraryFile(key('second.mp4')), 'data-offline');
      },
      (offline) => offline === 'false',
      { timeoutMs: 20_000, intervalMs: 300 },
    );
    await originalsIntact();
  });

  it('removes a link after asking, and the original stays on disk', async () => {
    await ensureOpen();
    await page.click(libraryFile(key('second.mp4')));
    // In the project's list, so that the question offers to take it out of the project too.
    await page.click(libraryAction('add'));
    await untilValue(
      async () =>
        ((await savedProject(page)).project.media as { name: string }[]).map((m) => m.name),
      (media) => media.includes('second.mp4'),
    );
    await page.click(`${LIBRARY} [data-library-sort="name"]`);
    const names = await page.$$eval(`${LIBRARY} [data-library-file]`, (all) =>
      all.map((row) => row.getAttribute('data-library-file')!),
    );
    const at = names.indexOf(key('second.mp4'));
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(names.length - 1);
    await page.click(libraryFile(key('second.mp4')));
    await page.keyboard.press('Delete');
    await page.waitForSelector('dialog[data-dialog="library-remove"][open]');
    expect(await page.locator('dialog[data-dialog="library-remove"] h3').innerText()).toBe(
      'Remove the link to “second.mp4”?',
    );
    expect(await page.locator('dialog[data-dialog="library-remove"]').innerText()).toContain(
      'The original file stays where it is.',
    );
    await shot('confirm-remove-link');
    await page.check('dialog[data-dialog="library-remove"] [data-also-remove]');
    await page.click('dialog[data-dialog="library-remove"] [data-action="confirm"]');
    await page.waitForSelector(libraryFile(key('second.mp4')), { state: 'detached' });
    // The row leaves the list a moment before the status line says what was done.
    await untilValue(status, (text) => text.includes('Removed 1 link'));
    await untilValue(
      () => page.evaluate(() => document.activeElement?.getAttribute('data-library-file')),
      (focused) => focused === names[at + 1],
    );
    await untilValue(
      async () =>
        ((await savedProject(page)).project.media as { name: string }[]).map((m) => m.name),
      (media) => !media.includes('second.mp4'),
    );
    // The original is still there, byte for byte.
    expect(await stateOf('second.mp4')).toEqual(before.get('second.mp4'));
    originals.delete('second.mp4');
    await originalsIntact();
  });

  it('lists exactly the unused files before removing them, and removes only those', async () => {
    await ensureOpen();
    await page.click(`${LIBRARY} [data-library-unused]`);
    await page.waitForSelector('dialog[data-dialog="library-unused"][open]');
    const listed = await page
      .locator('dialog[data-dialog="library-unused"] [data-unused]')
      .allInnerTexts();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toContain('old.png');
    await saveShot(page, 'media-library-confirm-unused');
    await page.click('dialog[data-dialog="library-unused"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="library-unused"]', { state: 'detached' });
    expect((await invoke(page, 'assets.list', {})).map((a) => a.name)).toContain('old.png');
    // Confirmed: old.png goes, the linked file and the used ones stay.
    await page.click(`${LIBRARY} [data-library-unused]`);
    await page.click('dialog[data-dialog="library-unused"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="library-unused"]', { state: 'detached' });
    await page.waitForSelector(libraryFile(key('old.png')), { state: 'detached' });
    const left = (await invoke(page, 'assets.list', {})).map((a) => a.name).sort();
    expect(left).toEqual(['recording.mp4', 'spare.png', 'used.png']);
    await untilValue(status, (text) => text.includes('Moved 1 unused file to the trash'));
    await originalsIntact();
    await closeLibrary(page);
  });

  it('says why a file just added stays, and Remove unused files agrees', async () => {
    await addPicture('fresh.png', [220, 30, 30, 255]);
    await openLibraryFromMedia(page);
    const used = page.locator(`${libraryFile(key('fresh.png'))} [data-library-used]`);
    await used.waitFor();
    // Unused in the sense of nothing naming it, but kept for the first minutes: it says so.
    await untilValue(
      () => used.innerText(),
      (text) => /^Kept \d+ more min$/.test(text),
    );
    expect(await used.getAttribute('data-tip')).toContain('Remove unused files leaves it');
    expect(await used.innerText()).not.toContain('Unused');
    await shot('kept');
    // Nothing is called Unused, and removing the unused files agrees: there is nothing to remove.
    expect(
      await page.locator(`${LIBRARY} [data-library-used]`, { hasText: 'Unused' }).count(),
    ).toBe(0);
    await page.click(`${LIBRARY} [data-library-unused]`);
    await untilValue(status, (text) => text.startsWith('No unused files'));
    expect(await page.locator('dialog[data-dialog="library-unused"]').count()).toBe(0);
    expect((await invoke(page, 'assets.list', {})).map((a) => a.name)).toContain('fresh.png');
    // The row is still told as kept afterwards, not as Unused.
    expect(await used.innerText()).toMatch(/^Kept /);
    await closeLibrary(page);
  });

  it('has the keys while it is open, also with the focus on the page', async () => {
    await openLibraryFromMedia(page);
    const onPage = (): Promise<boolean> =>
      page.evaluate(() => document.activeElement === document.body);
    // Asking for the unused files switches their button off for a moment: it has the focus again.
    await page.click(`${LIBRARY} [data-library-unused]`);
    await untilValue(status, (text) => text.startsWith('No unused files'));
    await untilValue(
      () => page.evaluate(() => document.activeElement?.hasAttribute('data-library-unused')),
      (focused) => focused === true,
    );
    // So has the row whose menu asked a question that was answered with no.
    await page.click(libraryFile(key('used.png')), { button: 'right' });
    await page.click('.menu.is-open [data-item="delete"]');
    await page.click('dialog[data-dialog="library-remove"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="library-remove"]', { state: 'detached' });
    await untilValue(
      () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.libraryFile),
      (focused) => focused === key('used.png'),
    );
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    expect(await onPage()).toBe(true);
    const before = JSON.stringify((await savedProject(page)).project);
    for (const pressed of ['Space', 'KeyV', 'Delete', 'Control+KeyZ', 'KeyE']) {
      await page.keyboard.press(pressed);
    }
    expect(await page.locator('.playback[data-studio]').count()).toBe(1);
    expect(JSON.stringify((await savedProject(page)).project)).toBe(before);
    expect(await page.locator(`${LIBRARY}[open]`).count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.waitForSelector(LIBRARY, { state: 'detached' });
    expect(await page.locator('.playback[data-studio][data-state="ready"]').count()).toBe(1);
  });

  it('opens from the settings with no project: Add to project is off', async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    await page.click('[data-category="library"]');
    await page.waitForSelector(
      '[data-setting="media-library"] [data-action="manage-media-library"]',
    );
    expect(await page.locator('[data-action="remove-unused-files"]').count()).toBe(0);
    await page.click('[data-action="manage-media-library"]');
    await page.waitForSelector(`${LIBRARY}[open] [data-library-file]`);
    await page.click(libraryFile(key('used.png')));
    expect(await page.getAttribute(libraryAction('add'), 'aria-disabled')).toBe('true');
    expect(await page.getAttribute(libraryAction('add'), 'data-tip')).toBe(
      'Open a project to add files',
    );
    // With no project open, the confirmation has no box to take the file out of one.
    await page.click(libraryAction('delete'));
    await page.waitForSelector('dialog[data-dialog="library-remove"][open] [data-users]');
    expect(
      await page.locator('dialog[data-dialog="library-remove"] [data-also-remove]').count(),
    ).toBe(0);
    await saveShot(page, 'media-library-confirm-from-settings');
    await page.click('dialog[data-dialog="library-remove"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="library-remove"]', { state: 'detached' });
    // Double-click does the same as Add to project, which is not available here.
    await page.dblclick(libraryFile(key('used.png')));
    expect(await status()).toBe('');
    await shot('from-settings');
    await closeLibrary(page);
    await originalsIntact();
  });
});
