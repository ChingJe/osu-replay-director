// End-to-end check of the style folders in the running studio, on a synthetic map played by Auto:
// a folder is made from the style of a combo element, edited by "someone else" (the test writes
// its files), and the studio follows it. Checked: what the dialog leaves when it is cancelled; the
// folder made in one step of the history that Ctrl+Z takes back; a new version drawn in the clip
// that was connected and in no other (its file, its picture and its place in the history); a
// version that is wrong leaving the picture and the project as they were, with the lines of
// what is wrong; looking at an earlier version and putting it back in the folder; Save as…;
// Install…; Open style folder…; and a card made from a style the same way.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, previewHash } from './preview-rig.ts';
import { layoutPresetNamed, savedProject } from './saved.ts';
import {
  openAutoStudio,
  savedClipIdsOfType,
  savedElementClip,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { saveShot } from './shots.ts';
import { chooseStyleMenuItem, setStylesOpen } from './style-menu.ts';
import { selectClipAndShow } from './timeline-parts.ts';
import { waitForPlayback } from './player.ts';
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
const DRAFT_CARD = /^draft-[0-9a-f]{16}:playerCard\./;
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

/** Opens the studio on the play again (the library after a start of the program). */
async function openStudioAgain(): Promise<void> {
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
}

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
    const newestPicture = await previewHash(page, at);
    await page.click('[data-studio="folder-previous"]');
    await untilVersion(`Version ${last - 1} of ${last}`);
    const earlier = await styleOf(first);
    expect(earlier).toMatch(DRAFT);
    // The earlier version draws differently (its element is 300 px to the left), and the newest
    // one draws as it did when it comes back.
    const earlierPicture = await previewHash(page, at);
    expect(earlierPicture).not.toBe(newestPicture);
    await page.click('[data-studio="folder-next"]');
    await untilVersion(`Version ${last} of ${last}`);
    expect(await previewHash(page, at)).toBe(newestPicture);
    await page.click('[data-studio="folder-previous"]');
    await untilVersion(`Version ${last - 1} of ${last}`);
    expect(await previewHash(page, at)).toBe(earlierPicture);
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

  it('starts a new folder from the version the clips are drawn in, named with the folder’s name', async () => {
    await selectClip(page, first);
    await chooseStyleMenuItem(page, 'new-style-folder');
    await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
    // Preselected, and told from the style it was made from by the folder's name.
    const shown = await page
      .locator('dialog[data-dialog="new-style-folder"] [data-select="folder-start"] .val')
      .innerText();
    expect(shown).toContain('my-combo');
    await saveShot(page, 'style-folder-dialog-from-folder');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="new-style-folder"]', { state: 'detached' });
  });

  it('shows a long folder name in the title of a dialog wrapped, not cut', async () => {
    // A folder with a 100-character name and nothing usable in it: the dialog that says why it
    // cannot be opened has the name in its title.
    const bad = path.join(launched.tempDir, 'x'.repeat(100));
    await mkdir(bad);
    await writeFile(path.join(bad, 'style.json'), '{ not json');
    await page.setViewportSize({ width: 1280, height: 720 });
    await answerImportDialog(launched.app, [bad]);
    await chooseStyleMenuItem(page, 'open-style-folder');
    await page.waitForSelector('dialog[data-dialog="style-folder-refused"][open]');
    const box = await page.evaluate(() => {
      const dialog = document.querySelector<HTMLElement>('[data-dialog="style-folder-refused"]')!;
      const title = dialog.querySelector('h3')!.getBoundingClientRect();
      const frame = dialog.getBoundingClientRect();
      const close = dialog.querySelector('.dialog__head button')!.getBoundingClientRect();
      return {
        right: title.right,
        frameRight: frame.right,
        height: title.height,
        close: close.right,
      };
    });
    // Inside the dialog, on more than one line, and the close button is still inside too.
    expect(box.right).toBeLessThanOrEqual(box.frameRight);
    expect(box.close).toBeLessThanOrEqual(box.frameRight);
    expect(box.height).toBeGreaterThan(30);
    await saveShot(page, 'style-folder-long-title');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="style-folder-refused"]', { state: 'detached' });
    await page.setViewportSize({ width: 1600, height: 900 });
  });

  it('keeps the keyboard on the control and the announcing place the same element', async () => {
    const mark = await page.evaluate(() => {
      const live = document.querySelector('[data-studio="folder-live"]')!;
      (live as unknown as { __mark: number }).__mark = 7;
      return live !== null;
    });
    expect(mark).toBe(true);
    const group = page.locator('[data-studio="style-folder"]');
    expect(await group.getAttribute('role')).toBe('group');
    expect(await group.getAttribute('aria-label')).toBe('my-combo');
    // The folder has a second version, and the keyboard is on `‹`.
    const next = await manifest();
    next.place = { x: next.place.x + 20, y: next.place.y };
    await writeFile(path.join(FOLDER(), 'style.json'), JSON.stringify(next, null, 2));
    await untilVersion('Version 2 of 2');
    await page.focus('[data-studio="folder-previous"]');
    const before = await versionText();
    const [shown, last] = /(\d+) of (\d+)/.exec(before)!.slice(1).map(Number) as [number, number];
    expect(last).toBeGreaterThan(1);
    await page.keyboard.press('Enter');
    await untilVersion(`Version ${shown - 1} of ${last}`);
    // The rows are drawn again, and the keyboard is put back on the control within a frame.
    await untilValue(
      () => page.evaluate(() => document.activeElement?.getAttribute('data-studio') ?? ''),
      (control) => ['folder-previous', 'folder-next'].includes(control),
    );
    // The same element announces, and says the version.
    const live = await page.evaluate(() => {
      const node = document.querySelector('[data-studio="folder-live"]') as HTMLElement & {
        __mark?: number;
      };
      return { mark: node.__mark, text: node.textContent };
    });
    expect(live.mark).toBe(7);
    expect(live.text).toContain(`Version ${shown - 1} of ${last}`);
    await page.click('[data-studio="folder-next"]');
    await untilVersion(`Version ${shown} of ${last}`);
  });

  it('offers no draft in the grid but the one in use', async () => {
    await setStylesOpen(page, true);
    const drafts = await page
      .locator('[data-studio="style-picker"] [data-style^="draft-"]')
      .count();
    expect(drafts).toBeLessThanOrEqual(1);
  });

  it('draws a card in a folder of its own, and a new version reaches that card and no other', async () => {
    const card = 'player-card';
    const other = 'beatmap-card';
    const cardStyle = async (id: string): Promise<string> =>
      (
        (await savedProject(page)).project.timeline.video
          .flatMap((track) => track.clips)
          .find((clip) => clip.id === id) as unknown as { styleId: string }
      ).styleId;
    const otherBefore = await cardStyle(other);
    await selectClipAndShow(page, `[data-clip="${card}"]`);
    await page.waitForSelector('[data-studio="style-picker"]');
    const cardFolder = path.join(launched.tempDir, 'my-card');
    await answerSaveDialog(launched.app, cardFolder);
    await chooseStyleMenuItem(page, 'new-style-folder');
    await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
    await page.click('dialog[data-dialog="new-style-folder"] [data-action="create"]');
    await page.waitForSelector('[data-studio="style-folder"][aria-label="my-card"]');
    const first = await untilValue(
      () => cardStyle(card),
      (style) => DRAFT_CARD.test(style),
    );
    expect(await cardStyle(other)).toBe(otherBefore);
    // Someone saves the folder: the card takes the new version, the other card does not.
    const file = path.join(cardFolder, 'style.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { version: string };
    manifest.version = '1.0.1';
    await writeFile(file, JSON.stringify(manifest, null, 2));
    const next = await untilValue(
      () => cardStyle(card),
      (style) => style !== first,
    );
    expect(next).toMatch(DRAFT_CARD);
    expect(await cardStyle(other)).toBe(otherBefore);
  });

  it('leaves the other project and a stored layout preset as they were when a version comes', async () => {
    await selectClip(page, first);
    const stored = async (id: string): Promise<string> =>
      JSON.stringify(await invoke(page, 'projects.get', { id }));
    const openId = async (): Promise<string> =>
      (await page.evaluate(() => window.__ordTestProject?.()))!.id!;
    await page.evaluate(() => window.__ordTestFlush?.());
    const projectA = await openId();
    // A layout preset made from the project as it is, and a copy of the project.
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.fill('[data-field="layout-preset-name"]', 'Folder look');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    const preset = await layoutPresetNamed(page, 'Folder look');
    const presetBytes = JSON.stringify(preset);
    await page.keyboard.press('Control+Shift+KeyS');
    await page.waitForSelector('dialog[data-dialog="version-name"]');
    await page.fill(
      'dialog[data-dialog="version-name"] [data-field="version-name"]',
      'Second copy',
    );
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[data-dialog="version-name"]', { state: 'detached' });
    await untilValue(openId, (id) => id !== projectA);
    await page.evaluate(() => window.__ordTestFlush?.());
    const projectAFile = await stored(projectA);
    // A new version of the folder: the open project (the copy) takes it, the other project and
    // the preset are as they were, byte for byte.
    const before = await styleOf(first);
    const next = await manifest();
    next.place = { x: next.place.x + 40, y: next.place.y };
    await writeFile(path.join(FOLDER(), 'style.json'), JSON.stringify(next, null, 2));
    await untilValue(
      () => styleOf(first),
      (style) => style !== before,
    );
    await page.evaluate(() => window.__ordTestFlush?.());
    expect(await stored(projectA)).toBe(projectAFile);
    expect(JSON.stringify(await layoutPresetNamed(page, 'Folder look'))).toBe(presetBytes);
  });

  it('keeps drawing the version after the folder was deleted and the program started again', async () => {
    const before = await styleOf(first);
    const picture = await previewHash(page, at);
    await page.evaluate(() => window.__ordTestFlush?.());
    await rm(FOLDER(), { recursive: true, force: true });
    launched = await launched.restart();
    page = launched.page;
    await openStudioAgain();
    expect(await styleOf(first)).toBe(before);
    expect(await previewHash(page, at)).toBe(picture);
  });
});
