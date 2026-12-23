// End-to-end check of a look folder (a whole look: layout.json and a folder of styles) in the
// running studio, on a synthetic map played by Auto. A folder is made from the built-in Arc look
// in the Layouts tab, edited by "someone else" (the test writes its files), and the studio follows
// it. Checked: what the dialog leaves when it is cancelled; the look put in as one step that
// Ctrl+Z takes back; a new accent in layout.json reaching every element that shares the theme,
// and one style.json changing only its own kind of element; a value the person set staying
// while the folder moves, the row offering Apply folder changes, and that being one step; looking
// at an earlier version (the picture of the monitor is that version's) and putting it back in the
// folder; Save to layout preset; a stored layout preset and another project keeping every byte
// while the folder is edited; then, for good: Install…, Open style folder… (also a folder that
// cannot be opened), Stop watching with the keyboard, and a folder edited while the program was
// closed that is followed when it is opened again.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cardClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newProjectId } from '@ord/core';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, previewHash } from './preview-rig.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { waitForPlayback } from './player.ts';
import { saveShot } from './shots.ts';
import {
  openAutoStudio,
  placeElement,
  savedElementClip,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';
import { undoNames } from './theme-section.ts';
import { quietFor, untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
/** A time in the play at which elements are drawn. */
let at: number;
const FOLDER = (): string => path.join(launched.tempDir, 'my-look');
const DRAFT = /^draft-[0-9a-f]{16}:/;
const ROW = '[data-studio="style-folder"]';
const DIALOG = 'dialog[data-dialog="new-look-folder"]';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await openAutoStudio(launched);
  at = onFrameGrid(playStart((await savedProject(page)).project.timeline) + 4000);
  await page.click('[data-tab="layouts"]');
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

const versionText = (): Promise<string> =>
  page.locator(`${ROW} [data-studio="folder-version"]`).innerText({ timeout: 30_000 });

async function untilVersion(text: string): Promise<void> {
  await untilValue(
    async () =>
      (await page.locator(`${ROW} [data-studio="folder-version"]`).count()) > 0 &&
      (await versionText()),
    (value) => value === text,
    { timeoutMs: 60_000 },
  );
}

/** The project as it is now: its clips, the cards and the thumbnail. */
async function project() {
  const { project: saved } = await savedProject(page);
  const { loudness: _measured, ...rest } = saved;
  return rest as unknown as {
    timeline: { video: { clips: { id: string; kind: string; styleId: string }[] }[] };
    scenes: unknown;
    thumbnail: { styleId: string };
    /** Measured in the background: it appears while the checks run. */
    loudness?: unknown;
  };
}

/** Every style the project draws something in: elements, cards and the thumbnail. */
async function styleIds(): Promise<{
  elements: Map<string, string>;
  cards: string[];
  thumb: string;
}> {
  const saved = await project();
  const clips = saved.timeline.video.flatMap((track) => track.clips);
  return {
    elements: new Map(
      clips.filter((clip) => clip.kind === 'element').map((clip) => [clip.id, clip.styleId]),
    ),
    cards: cardClipsOf(saved.timeline as never).map(
      (clip) => (clip as { styleId: string }).styleId,
    ),
    thumb: saved.thumbnail.styleId,
  };
}

/** The parts of `layout.json` the checks read and change. */
interface Layout {
  theme: { accent: string };
  elements: Record<string, { box?: { x: number } | null }>;
  [key: string]: unknown;
}
const saveChip = (): Promise<string | null> =>
  page.locator('[data-studio="save-status"]').getAttribute('data-state');
/** What the Undo button says it would take back: the history is as it was when this is. */
const undoTipOf = (): Promise<string | null> =>
  page.locator('[data-studio="undo"]').getAttribute('data-tip');

const layoutFile = async (): Promise<Layout> =>
  JSON.parse(await readFile(path.join(FOLDER(), 'layout.json'), 'utf8'));
const writeLayout = (layout: unknown): Promise<void> =>
  writeFile(path.join(FOLDER(), 'layout.json'), JSON.stringify(layout, null, 2));

describe('a look folder made from the built-in Arc look', () => {
  it('leaves the project as it was when the dialog is cancelled, by its button or by Escape', async () => {
    // The project as the studio has it now: reading the saved one has the page write what waits,
    // which the mark would show.
    const live = (): Promise<unknown> =>
      page.evaluate(() => window.__ordTestProject?.()?.project ?? null);
    // The loudness of the mix is measured in the background: the project changes once.
    await untilValue(
      async () => (await live()) as { loudness: unknown } | null,
      (now) => now?.loudness != null,
    );
    const chip = await saveChip();
    const before = await live();
    const undoTip = await undoTipOf();
    for (const how of ['button', 'escape'] as const) {
      await page.click('[data-studio="new-style-folder"]');
      await page.waitForSelector(`${DIALOG}[open]`);
      await page.click(`${DIALOG} [data-select="look-start"] .select__btn`);
      await page.click(
        `${DIALOG} [data-select="look-start"] [role="option"][data-value="built-in:builtin:arc"]`,
      );
      await page.waitForSelector(`${DIALOG} [data-action="create"]:not([disabled])`);
      await page.waitForSelector(`${DIALOG} [data-field="look-unheld"]`);
      if (how === 'button') await page.click(`${DIALOG} [data-action="cancel"]`);
      else await page.keyboard.press('Escape');
      await page.waitForSelector(DIALOG, { state: 'detached' });
      expect(await saveChip()).toBe(chip);
      expect(await undoTipOf()).toBe(undoTip);
      expect(await live()).toEqual(before);
    }
    expect(await page.locator(ROW).count()).toBe(0);
  });

  it('is put in as one step: every element, card and the thumbnail in the folder’s styles, and Ctrl+Z gives all back', async () => {
    const before = await styleIds();
    await answerSaveDialog(launched.app, FOLDER());
    await page.click('[data-studio="new-style-folder"]');
    await page.waitForSelector(`${DIALOG}[open]`);
    await page.click(`${DIALOG} [data-select="look-start"] .select__btn`);
    await page.click(
      `${DIALOG} [data-select="look-start"] [role="option"][data-value="built-in:builtin:arc"]`,
    );
    await page.waitForSelector(`${DIALOG} [data-action="create"]:not([disabled])`);
    await saveShot(page, 'look-folder-dialog');
    await page.click(`${DIALOG} [data-action="create"]`);
    await page.waitForSelector(ROW);
    expect(await page.locator(`${ROW} .studio-folder__name`).innerText()).toBe('my-look');
    expect(await versionText()).toBe('Version 1 of 1');
    const after = await untilValue(styleIds, (now) => DRAFT.test(now.thumb));
    expect([...after.elements.values()].length).toBeGreaterThan(0);
    expect([...after.elements.values()].every((id) => DRAFT.test(id))).toBe(true);
    expect(after.cards.length).toBeGreaterThan(0);
    expect(after.cards.every((id) => DRAFT.test(id))).toBe(true);
    // Nothing of the look is marked as changed: the row is at peace.
    expect(await page.locator('[data-studio="folder-modified"]').count()).toBe(0);
    await saveShot(page, 'look-folder-row');
    await undoNames(page, 'New style folder');
    await page.keyboard.press('Control+z');
    await untilValue(styleIds, (now) => ![...now.elements.values()].some((id) => DRAFT.test(id)));
    expect(DRAFT.test((await styleIds()).thumb)).toBe(false);
    expect((await styleIds()).elements).toEqual(before.elements);
    await page.keyboard.press('Control+Shift+z');
    await untilValue(styleIds, (now) => DRAFT.test(now.thumb));
    await page.waitForSelector(ROW);
  });

  it('draws a new accent in every element that shares the theme, and one style.json in its kind of element only', async () => {
    const layout = await layoutFile();
    const clipsBefore = await savedElementClips(page);
    const accent = '#12ab34';
    expect(layout.theme.accent).not.toBe(accent);
    await writeLayout({ ...layout, theme: { ...layout.theme, accent } });
    await untilVersion('Version 2 of 2');
    await savedProjectWhen(page, (saved) =>
      saved.project.timeline.video.some((track) =>
        track.clips.some((clip) => clip.kind === 'element' && clip.theme?.accent === accent),
      ),
    );
    const sharing = (await savedElementClips(page)).filter((clip) => clip.theme.accent === accent);
    // Every element that had the folder's accent has the new one.
    const had = clipsBefore.filter((clip) => clip.theme.accent === layout.theme.accent);
    expect(had.length).toBeGreaterThan(0);
    expect(sharing.map((clip) => clip.id).sort()).toEqual(had.map((clip) => clip.id).sort());
    // One style.json: only that kind of element is drawn in another style.
    const before = await styleIds();
    const file = path.join(FOLDER(), 'styles', 'combo', 'style.json');
    const style = JSON.parse(await readFile(file, 'utf8')) as { place: { x: number; y: number } };
    await writeFile(
      file,
      JSON.stringify({ ...style, place: { x: style.place.x + 40, y: style.place.y } }, null, 2),
    );
    await untilVersion('Version 3 of 3');
    const after = await untilValue(styleIds, (now) =>
      [...now.elements].some(([id, style]) => style !== before.elements.get(id)),
    );
    const changed = [...after.elements].filter(([id, style]) => style !== before.elements.get(id));
    const types = new Set(
      (await savedElementClips(page))
        .filter((clip) => changed.some(([id]) => id === clip.id))
        .map((clip) => clip.type),
    );
    expect([...types]).toEqual(['combo']);
    expect(after.thumb).toBe(before.thumb);
  });

  it('keeps what the person moved while the folder moves, offers Apply folder changes, and that is one step', async () => {
    const layout = await layoutFile();
    const combos = (await savedElementClips(page)).filter((clip) => clip.type === 'combo');
    const mine = combos[0]!;
    await selectClip(page, mine.id);
    await placeElement(page, mine.id, 123, 87);
    const moved = (await savedElementClip(page, mine.id)).transform.position.value;
    const everyBefore = await savedElementClips(page);
    // The folder moves the element (and every other one with a box).
    const elements = Object.fromEntries(
      Object.entries(layout.elements).map(([type, entry]) => [
        type,
        entry.box === undefined || entry.box === null
          ? entry
          : { ...entry, box: { ...entry.box, x: entry.box.x + 60 } },
      ]),
    );
    await writeLayout({ ...layout, elements });
    await untilVersion('Version 4 of 4');
    await page.waitForSelector('[data-studio="folder-apply"]');
    expect(await page.locator('[data-studio="folder-modified"]').textContent()).toContain(
      'Modified',
    );
    await saveShot(page, 'look-folder-row-modified');
    // The person's element stays where they put it.
    expect((await savedElementClip(page, mine.id)).transform.position.value).toEqual(moved);
    // The other elements that the folder places have followed it.
    const everyAfter = await savedElementClips(page);
    const followed = everyBefore.filter(
      (clip) => clip.id !== mine.id && layout.elements[clip.type]?.box != null,
    );
    expect(followed.length).toBeGreaterThan(0);
    for (const clip of followed) {
      const now = everyAfter.find((entry) => entry.id === clip.id)!;
      expect(JSON.stringify(now.transform), `${clip.type} follows the folder`).not.toBe(
        JSON.stringify(clip.transform),
      );
    }
    await page.click('[data-studio="folder-apply"]');
    await untilValue(
      async () => (await savedElementClip(page, mine.id)).transform.position.value,
      (value) => value[0] !== moved[0] || value[1] !== moved[1],
    );
    await page.waitForSelector('[data-studio="folder-apply"]', { state: 'detached' });
    await page.keyboard.press('Control+z');
    await untilValue(
      async () => (await savedElementClip(page, mine.id)).transform.position.value,
      (value) => value[0] === moved[0] && value[1] === moved[1],
    );
    await page.waitForSelector('[data-studio="folder-apply"]');
  });

  it('looks at an earlier version, and Use this version puts it back in the folder', async () => {
    const [shown, last] = /(\d+) of (\d+)/
      .exec(await versionText())!
      .slice(1)
      .map(Number) as [number, number];
    expect(shown).toBe(last);
    // The last write moved every box 60 px to the right: the earlier version is the file before it.
    const newest = await layoutFile();
    const newestPicture = await previewHash(page, at);
    await page.click('[data-studio="folder-previous"]');
    await untilVersion(`Version ${last - 1} of ${last}`);
    // The monitor draws the earlier version: another picture; `›` gives the first one back.
    const earlierPicture = await previewHash(page, at);
    expect(earlierPicture).not.toBe(newestPicture);
    await page.click('[data-studio="folder-next"]');
    await untilVersion(`Version ${last} of ${last}`);
    expect(await previewHash(page, at)).toBe(newestPicture);
    await page.click('[data-studio="folder-previous"]');
    await untilVersion(`Version ${last - 1} of ${last}`);
    expect(await previewHash(page, at)).toBe(earlierPicture);
    // The folder still holds the newest file until the earlier version is used.
    expect(await layoutFile()).toEqual(newest);
    await page.click('[data-studio="folder-use"]');
    await untilVersion(`Version ${last + 1} of ${last + 1}`);
    const back = Object.fromEntries(
      Object.entries(newest.elements).map(([type, entry]) => [
        type,
        entry.box == null ? entry : { ...entry, box: { ...entry.box, x: entry.box.x - 60 } },
      ]),
    );
    expect(await layoutFile()).toEqual({ ...newest, elements: back });
    await quietFor(2_000);
    expect(await versionText()).toBe(`Version ${last + 1} of ${last + 1}`);
  });

  it('Save to layout preset writes the studio’s values into layout.json as a new version, and nothing is modified after', async () => {
    // What the person moved cannot be written into layout.json (the folder holds a box, not a
    // position): it is given up first; then a value the file holds is changed, and saved.
    await page.click('[data-studio="folder-apply"]');
    await page.waitForSelector('[data-studio="folder-modified"]', { state: 'detached' });
    const mine = (await savedElementClips(page)).find((clip) => clip.type === 'combo')!;
    const accent = '#abcdef';
    const refused = await page.evaluate(
      ([id, value]) =>
        window.__ordTestEdit!({ op: 'setThemeItem', clips: [id!], item: 'accent', value: value! }),
      [mine.id, accent],
    );
    expect(refused).toBeNull();
    await page.waitForSelector('[data-studio="folder-save-layout"]');
    expect(await page.locator('[data-studio="folder-modified"]').innerText()).toContain(
      'Combo: theme accent',
    );
    const [, last] = /(\d+) of (\d+)/
      .exec(await versionText())!
      .slice(1)
      .map(Number) as [number, number];
    const before = await layoutFile();
    await page.click('[data-studio="folder-save-layout"]');
    await untilVersion(`Version ${last + 1} of ${last + 1}`);
    expect(JSON.stringify(await layoutFile())).toContain(accent);
    expect(await layoutFile()).not.toEqual(before);
    await page.waitForSelector('[data-studio="folder-modified"]', { state: 'detached' });
    expect(await page.locator('[data-studio="folder-save-layout"]').count()).toBe(0);
  });

  it('changes only the project that follows the folder, and no stored layout preset', async () => {
    await page.click(`${ROW} [data-studio="folder-save-as"]`);
    await page.click('[data-item="folder-save-mine"]');
    const stored = await untilValue(
      () => invoke(page, 'layoutPresets.list', {}),
      (list) => list.length > 0,
    );
    const presetBefore = JSON.stringify(stored);
    // A second project, made from this one, that does not follow the folder.
    const mine = await savedProject(page);
    const other = newProjectId();
    await invoke(page, 'projects.save', {
      id: other,
      meta: { ...mine.meta, name: 'Another version' },
      project: mine.project,
      create: true,
    });
    const otherBefore = JSON.stringify(await invoke(page, 'projects.get', { id: other }));
    const layout = await layoutFile();
    await writeLayout({ ...layout, theme: { ...layout.theme, accent: '#aa00bb' } });
    await untilValue(
      async () => (await savedElementClips(page)).some((clip) => clip.theme.accent === '#aa00bb'),
      Boolean,
      { timeoutMs: 60_000 },
    );
    expect(JSON.stringify(await invoke(page, 'projects.get', { id: other }))).toBe(otherBefore);
    expect(JSON.stringify(await invoke(page, 'layoutPresets.list', {}))).toBe(presetBefore);
  });
  it('keeps the keyboard on the control it pressed, with one element announcing the version', async () => {
    expect(await page.locator('[data-studio="folder-live"]').count()).toBe(1);
    const was = await versionText();
    await page.focus('[data-studio="folder-previous"]');
    await page.keyboard.press('Enter');
    await untilValue(versionText, (text) => text !== was);
    await untilValue(
      () => page.evaluate(() => document.activeElement?.getAttribute('data-studio')),
      (focused) => focused === 'folder-previous',
    );
    expect(await page.locator('[data-studio="folder-live"]').textContent()).toContain('Version');
    await page.focus('[data-studio="folder-next"]');
    await page.keyboard.press('Enter');
    await untilValue(versionText, (text) => text === was);
  });

  it('lists what is wrong with layout.json by its file, keeps the project, and lets it go when mended', async () => {
    const good = await readFile(path.join(FOLDER(), 'layout.json'), 'utf8');
    const before = await styleIds();
    await writeFile(path.join(FOLDER(), 'layout.json'), '{ "format": ');
    await page.waitForSelector(`${ROW} [data-studio="folder-problems"] .studio-problem`, {
      timeout: 60_000,
    });
    expect(await page.locator(`${ROW} [data-studio="folder-problems"]`).innerText()).toContain(
      'layout.json',
    );
    expect(await styleIds()).toEqual(before);
    await saveShot(page, 'look-folder-row-error');
    await writeFile(path.join(FOLDER(), 'layout.json'), good);
    await untilValue(
      () => page.locator(`${ROW} [data-studio="folder-problems"] .studio-problem`).count(),
      (count) => count === 0,
      { timeoutMs: 60_000 },
    );
  });

  it('opens and closes the dialog with the keyboard alone', async () => {
    await page.focus('[data-studio="new-style-folder"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector(`${DIALOG}[open]`);
    await page.keyboard.press('Escape');
    await page.waitForSelector(DIALOG, { state: 'detached' });
  });
});

describe('a look folder lived with for good', () => {
  const REFUSED = 'dialog[data-dialog="style-folder-refused"]';
  /** The rows by the folder's name. */
  const rowNames = (): Promise<string[]> =>
    page.locator(`${ROW} .studio-folder__name`).allInnerTexts();
  const focused = (): Promise<string> =>
    page.evaluate(() => {
      const node = document.activeElement;
      const row = node?.closest('[data-studio="style-folder"]');
      return `${node?.getAttribute('data-studio') ?? ''}|${row?.getAttribute('aria-label') ?? ''}`;
    });
  const openFolder = async (folder: string): Promise<void> => {
    await answerImportDialog(launched.app, [folder]);
    await page.click('[data-studio="open-style-folder"]');
  };

  it('Install… puts the installed styles in every clip of the folder’s and stops watching it', async () => {
    const before = await styleIds();
    expect([...before.elements.values()].every((id) => DRAFT.test(id))).toBe(true);
    await page.click(`${ROW} [data-studio="folder-install"]`);
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
    await page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
    await page.waitForSelector(ROW, { state: 'detached', timeout: 60_000 });
    const after = await untilValue(styleIds, (now) => !DRAFT.test(now.thumb));
    expect([...after.elements.values()].some((id) => DRAFT.test(id))).toBe(false);
    expect(after.cards.some((id) => DRAFT.test(id))).toBe(false);
    await undoNames(page, `Install ${path.basename(FOLDER())}`);
  });

  it('Open style folder… puts a look the project holds none of in whole, as one step', async () => {
    await openFolder(FOLDER());
    await page.waitForSelector(ROW);
    const after = await untilValue(styleIds, (now) => DRAFT.test(now.thumb));
    expect([...after.elements.values()].every((id) => DRAFT.test(id))).toBe(true);
    await undoNames(page, 'Open style folder');
    expect(await rowNames()).toEqual([path.basename(FOLDER())]);
  });

  it('lists what is wrong with a folder that cannot be opened in a dialog, also one of a single style, and no toast', async () => {
    const bad = path.join(launched.tempDir, 'bad-look');
    await mkdir(bad, { recursive: true });
    await writeFile(path.join(bad, 'layout.json'), '{ "format": ');
    const single = path.join(launched.tempDir, 'one-style');
    await cp(path.join(FOLDER(), 'styles', 'combo'), single, { recursive: true });
    for (const [folder, name] of [
      [bad, 'bad-look'],
      [single, 'one-style'],
    ] as const) {
      await openFolder(folder);
      await page.waitForSelector(`${REFUSED}[open]`);
      expect(await page.locator(REFUSED).innerText()).toContain(name);
      expect(await page.locator('.toast').count()).toBe(0);
      if (folder === bad) await saveShot(page, 'look-folder-refused');
      await page.click(`${REFUSED} [data-action="cancel"]`);
      await page.waitForSelector(REFUSED, { state: 'detached' });
    }
    expect(await rowNames()).toEqual([path.basename(FOLDER())]);
  });

  it('Stop watching moves the keyboard to the next row, and from the last to New style folder…', async () => {
    const second = path.join(launched.tempDir, 'second-look');
    await cp(FOLDER(), second, { recursive: true });
    await openFolder(second);
    await untilValue(rowNames, (names) => names.length === 2);
    await page
      .locator(`${ROW}[aria-label="${path.basename(FOLDER())}"] [data-studio="folder-stop"]`)
      .click();
    await untilValue(rowNames, (names) => names.length === 1);
    await untilValue(focused, (now) => now === 'folder-stop|second-look');
    await page.keyboard.press('Enter');
    await untilValue(rowNames, (names) => names.length === 0);
    await untilValue(focused, (now) => now.startsWith('new-style-folder|'));
  });

  /** Closes the program, runs `edit`, and opens the project and its folder again; the undo tip before the folder was opened. */
  async function editedWhileClosed(edit: () => Promise<void>): Promise<string | null> {
    await page.evaluate(() => window.__ordTestFlush?.());
    launched = await launched.restart(edit);
    page = launched.page;
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.click('#beatmap-sets [data-set-id]');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });
    await page.click('[data-tab="layouts"]');
    const tip = await undoTipOf();
    await openFolder(FOLDER());
    await page.waitForSelector(ROW);
    return tip;
  }

  /** Moves the combo in its style.json, the only file changed. */
  async function moveComboStyle(): Promise<void> {
    const file = path.join(FOLDER(), 'styles', 'combo', 'style.json');
    const style = JSON.parse(await readFile(file, 'utf8')) as { place: { x: number; y: number } };
    const place = { x: style.place.x + 40, y: style.place.y };
    await writeFile(file, JSON.stringify({ ...style, place }, null, 2));
  }

  it('follows a folder that was edited while the program was closed, and keeps what the person changed', async () => {
    await openFolder(FOLDER());
    await page.waitForSelector(ROW);
    await untilVersion('Version 1 of 1');
    const clips = (await savedElementClips(page)).filter((clip) => clip.type === 'combo');
    const mine = clips[0]!;
    await selectClip(page, mine.id);
    await placeElement(page, mine.id, 111, 99);
    const moved = (await savedElementClip(page, mine.id)).transform.position.value;
    const draftBefore = (await savedElementClip(page, mine.id)).styleId;
    const accent = '#34cc56';
    const pictureBefore = await previewHash(page, at);
    const tip = await editedWhileClosed(async () => {
      const layout = await layoutFile();
      await writeLayout({ ...layout, theme: { ...layout.theme, accent } });
      await moveComboStyle();
    });
    // The picture is the new one: the combo is drawn in the style as it is now, the theme is the
    // new accent, and the person's own place is still theirs.
    await untilValue(
      async () => (await savedElementClip(page, mine.id)).styleId,
      (id) => id !== draftBefore && DRAFT.test(id),
    );
    await untilValue(
      async () =>
        (await savedElementClips(page)).filter((clip) => clip.theme.accent === accent).length,
      (count) => count > 0,
    );
    expect((await savedElementClip(page, mine.id)).transform.position.value).toEqual(moved);
    expect(await previewHash(page, at)).not.toBe(pictureBefore);
    // Following is no step of the history.
    expect(await undoTipOf()).toBe(tip);
  });

  it('still follows it when only a style.json changes, each time the program is closed', async () => {
    const mine = (await savedElementClips(page)).find((clip) => clip.type === 'combo')!;
    let drawn = mine.styleId;
    for (let run = 0; run < 2; run++) {
      const tip = await editedWhileClosed(moveComboStyle);
      drawn = await untilValue(
        async () => (await savedElementClip(page, mine.id)).styleId,
        (id) => id !== drawn && DRAFT.test(id),
      );
      // Followed, not put in whole again: no step, and the person's own place stays.
      expect(await undoTipOf()).toBe(tip);
      expect((await savedElementClip(page, mine.id)).transform.position.value).toEqual(
        mine.transform.position.value,
      );
    }
  });
});
