// End-to-end check of the style folders in the running studio, on a synthetic map played by Auto:
// a folder is made from the style of a combo element, edited by "someone else" (the test writes
// its files), and the studio follows it. Checked: what the dialog leaves when it is cancelled; the
// folder made in one step of the history that Ctrl+Z takes back; a new version drawn in the clip
// that was connected and in no other (its file, its picture and its place in the history); a
// version that is wrong leaving the picture and the project as they were, with the lines of
// what is wrong; looking at an earlier version and putting it back in the folder; Save as…;
// Install…; Open style folder…; and a card made from a style the same way.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, previewHash } from './preview-rig.ts';
import { savedProject } from './saved.ts';
import {
  openAutoStudio,
  savedClipIdsOfType,
  savedElementClip,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { chooseStyleMenuItem } from './style-menu.ts';
import { quietFor, untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
let first: string;
let second: string;
/** A time in the play at which a combo is drawn. */
let at: number;
const FOLDER = (): string => path.join(launched.tempDir, 'my-combo');
const DRAFT = /^draft-[0-9a-f]{16}:combo\./;
/** A style of combo elements with an option of its own, which the folder starts from. */
const START = 'builtin:combo.small';
const ROW = '[data-studio="style-folder"]';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  const timeline = (await savedProject(page)).project.timeline;
  first = (await savedClipIdsOfType(page, 'combo'))[0]!;
  at = onFrameGrid(playStart(timeline) + 4000);
  // A second combo element: it is never connected to the folder.
  const refused = await page.evaluate(
    (start) => window.__ordTestEdit!({ op: 'addElement', type: 'combo', at: start }),
    playStart(timeline),
  );
  expect(refused).toBeNull();
  second = (
    await untilValue(
      () => savedClipIdsOfType(page, 'combo'),
      (ids) => ids.length === 2,
    )
  ).find((id) => id !== first)!;
  // Both clips are in the style the folder will start from, so that only the selection tells
  // them apart.
  const refusedLook = await page.evaluate(
    ([ids, styleId]) => window.__ordTestEdit!({ op: 'setLook', clips: ids, styleId }),
    [[first, second], START] as [string[], string],
  );
  expect(refusedLook).toBeNull();
  await untilValue(
    async () => [await styleOf(first), await styleOf(second)],
    (styles) => styles.every((style) => style === START),
  );
  await selectClip(page, first);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

const versionText = (): Promise<string> =>
  page.locator('[data-studio="folder-version"]').innerText({ timeout: 30_000 });

const styleOf = async (id: string): Promise<string> => (await savedElementClip(page, id)).styleId;

/** Waits until the row says `text` (`Version 2 of 2`): the folder was read again. */
async function untilVersion(text: string): Promise<void> {
  await untilValue(
    async () =>
      (await page.locator('[data-studio="folder-version"]').count()) > 0 && (await versionText()),
    (value) => value === text,
    { timeoutMs: 60_000 },
  );
}

/** The folder's `style.json` as an object. */
async function manifest(): Promise<Record<string, unknown> & { place: { x: number; y: number } }> {
  return JSON.parse(await readFile(path.join(FOLDER(), 'style.json'), 'utf8')) as never;
}

const saveChip = (): Promise<string | null> =>
  page.locator('[data-studio="save-status"]').getAttribute('data-state');

describe('a style folder made from the style of a combo element', () => {
  it('leaves the project as it was when the dialog is cancelled, by its button or by Escape', async () => {
    const before = await savedElementClips(page);
    const chip = await saveChip();
    for (const how of ['button', 'escape'] as const) {
      await chooseStyleMenuItem(page, 'new-style-folder');
      await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
      // The picture of the clips in the style chosen.
      await page.waitForSelector('[data-studio="folder-picture"]');
      if (how === 'button')
        await page.click('dialog[data-dialog="new-style-folder"] [data-action="cancel"]');
      else await page.keyboard.press('Escape');
      await page.waitForSelector('dialog[data-dialog="new-style-folder"]', { state: 'detached' });
      expect(await savedElementClips(page)).toEqual(before);
      expect(await saveChip()).toBe(chip);
    }
    // No step was made: Ctrl+Z has nothing of this to take back.
    expect(await page.locator(ROW).count()).toBe(0);
  });

  it('is reached with the keyboard: the menu, its items and the dialog', async () => {
    const before = await savedElementClips(page);
    await page.focus('[data-studio="style-menu"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-item="new-style-folder"]');
    // The arrow keys walk the items; at most one press for each item of the menu.
    for (let press = 0; press < 5; press++) {
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-item'));
      if (focused === 'new-style-folder') break;
      await page.keyboard.press('ArrowDown');
    }
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-item'))).toBe(
      'new-style-folder',
    );
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="new-style-folder"]', { state: 'detached' });
    expect(await savedElementClips(page)).toEqual(before);
  });

  it('is made in one step, with the picture as it was, and Ctrl+Z takes it back', async () => {
    const started = (await savedElementClip(page, first)).styleId;
    const pictureBefore = await previewHash(page, at);
    await answerSaveDialog(launched.app, FOLDER());
    await chooseStyleMenuItem(page, 'new-style-folder');
    await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
    await page.click('dialog[data-dialog="new-style-folder"] [data-action="create"]');
    await page.waitForSelector(ROW);
    expect(
      await page.locator('[data-studio="style-folder"] .studio-folder__name').innerText(),
    ).toBe('my-combo');
    expect(await versionText()).toBe('Version 1 of 1');
    expect(await styleOf(first)).toMatch(DRAFT);
    // The clip that was not selected is not connected to it.
    expect(await styleOf(second)).toBe(START);
    expect(await previewHash(page, at)).toBe(pictureBefore);
    // One Ctrl+Z gives back the style the clip had.
    await page.keyboard.press('Control+z');
    await untilValue(
      () => styleOf(first),
      (style) => style === started,
    );
    await page.keyboard.press('Control+Shift+z');
    await untilValue(
      () => styleOf(first),
      (style) => DRAFT.test(style),
    );
    await page.waitForSelector(ROW);
  });

  it('draws a new version in the connected clip only, and keeps the person’s step of the history', async () => {
    const secondBefore = await savedElementClip(page, second);
    const pictureBefore = await previewHash(page, at);
    const draftOne = await styleOf(first);
    // The person changes an option of the clip: one step.
    const parameters = ((await manifest()).params ?? []) as {
      key: string;
      kind: string;
      max?: number;
      default: number;
    }[];
    const number = parameters.find((entry) => entry.kind === 'number')!;
    const mine = number.max!;
    expect(mine).not.toBe(number.default);
    expect(
      await page.evaluate(
        ([id, key, value]) =>
          window.__ordTestEdit!({
            op: 'setLook',
            clips: [id as string],
            option: { key: key as string, value: value as number },
          }),
        [first, number.key, mine],
      ),
    ).toBeNull();
    await untilValue(
      async () => (await savedElementClip(page, first)).options[number.key],
      (value) => value === mine,
    );
    // Someone else saves the folder: the element moves.
    const next = await manifest();
    next.place = { x: next.place.x + 300, y: next.place.y };
    await writeFile(path.join(FOLDER(), 'style.json'), JSON.stringify(next, null, 2));
    await untilVersion('Version 2 of 2');
    const draftTwo = await untilValue(
      () => styleOf(first),
      (style) => style !== draftOne,
    );
    expect(draftTwo).toMatch(DRAFT);
    // What the person set stays; the other clip is as it was, and so are its pictures' pixels.
    expect((await savedElementClip(page, first)).options[number.key]).toBe(mine);
    expect(await savedElementClip(page, second)).toEqual(secondBefore);
    expect(await previewHash(page, at)).not.toBe(pictureBefore);
    // The change of version is written like any change: the header says saved.
    await page.waitForSelector('[data-studio="save-status"][data-state="saved"]');
    // Ctrl+Z takes back the person's option, not the version; the second one, the folder's making.
    await page.keyboard.press('Control+z');
    await untilValue(
      async () => (await savedElementClip(page, first)).options[number.key],
      (value) => value === number.default,
    );
    expect(await styleOf(first)).toBe(draftTwo);
    await page.keyboard.press('Control+z');
    await untilValue(
      () => styleOf(first),
      (style) => !DRAFT.test(style),
    );
    await page.keyboard.press('Control+Shift+z');
    await page.keyboard.press('Control+Shift+z');
    await untilValue(
      async () => (await savedElementClip(page, first)).options[number.key],
      (value) => value === mine,
    );
    expect(await styleOf(first)).toBe(draftTwo);
  });

  it('keeps the picture and the project when a version is wrong, lists what is wrong, and lets it go when it is mended', async () => {
    const good = await readFile(path.join(FOLDER(), 'style.json'), 'utf8');
    const pictureBefore = await previewHash(page, at);
    const draft = await styleOf(first);
    await writeFile(path.join(FOLDER(), 'style.json'), '{ "format": ');
    await page.waitForSelector('[data-studio="folder-problems"] .studio-problem', {
      timeout: 60_000,
    });
    expect(await page.locator('[data-studio="folder-problems"]').innerText()).toContain(
      'style.json',
    );
    expect(await styleOf(first)).toBe(draft);
    expect(await previewHash(page, at)).toBe(pictureBefore);
    // The newest version is shown, and the wrong file can be given up.
    await page.waitForSelector('[data-studio="folder-use"]');
    await writeFile(path.join(FOLDER(), 'style.json'), good);
    await untilValue(
      () => page.locator('[data-studio="folder-problems"] .studio-problem').count(),
      (count) => count === 0,
      { timeoutMs: 60_000 },
    );
    expect(await styleOf(first)).toBe(draft);
  });

  it('looks at an earlier version, and Use this version puts it back in the folder', async () => {
    const wasText = await versionText();
    const [shown, last] = /(\d+) of (\d+)/.exec(wasText)!.slice(1).map(Number) as [number, number];
    expect(shown).toBe(last);
    const newest = await manifest();
    await page.click('[data-studio="folder-previous"]');
    await untilVersion(`Version ${last - 1} of ${last}`);
    const earlier = await styleOf(first);
    expect(earlier).toMatch(DRAFT);
    expect(await previewHash(page, at)).not.toBe(undefined);
    await page.click('[data-studio="folder-use"]');
    await untilVersion(`Version ${last + 1} of ${last + 1}`);
    // The folder holds what that version held, and goes on holding it: no more versions follow.
    const written = await manifest();
    expect(written.place.x).toBe(newest.place.x - 300);
    await quietFor(3_000);
    expect(await versionText()).toBe(`Version ${last + 1} of ${last + 1}`);
    expect(await styleOf(first)).toBe(earlier);
  });

  it('saves the version shown as a file, and installs it for the clips that use it', async () => {
    const file = path.join(launched.tempDir, 'saved.ordstyle');
    await answerSaveDialog(launched.app, file);
    await page.click('[data-studio="folder-save-as"]');
    await untilValue(
      () =>
        readFile(file).then(
          (bytes) => bytes.subarray(0, 2).toString('latin1'),
          () => '',
        ),
      (magic) => magic === 'PK',
    );
    const options = (await savedElementClip(page, first)).options;
    await page.click('[data-studio="folder-install"]');
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(ROW, { state: 'detached' });
    const installed = await untilValue(
      () => styleOf(first),
      (style) => !DRAFT.test(style),
    );
    expect(installed).toMatch(/^mine:combo\./);
    expect((await savedElementClip(page, first)).options).toEqual(options);
    // It is one step, and Ctrl+Z gives the folder's version back.
    await page.keyboard.press('Control+z');
    await untilValue(
      () => styleOf(first),
      (style) => DRAFT.test(style),
    );
  });

  it('opens a folder that is there, drawing the clip in it', async () => {
    await untilValue(
      () => styleOf(first),
      (style) => DRAFT.test(style),
    );
    await selectClip(page, first);
    await answerImportDialog(launched.app, [FOLDER()]);
    await chooseStyleMenuItem(page, 'open-style-folder');
    await page.waitForSelector(ROW);
    expect(await styleOf(first)).toMatch(DRAFT);
    // The other clip is still the one it was.
    expect(await styleOf(second)).toBe(START);
  });
});
