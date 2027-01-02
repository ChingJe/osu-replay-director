// The character that is made of pictures, in the running studio: what an export draws of it, two
// clips with colours and a device of their own, the change of Style, and a folder made from its style.
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { answerImportDialog } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { savedProject } from './saved.ts';
import { savedClipIdsOfType, savedElementClip, selectClip } from './studio-elements.ts';
import { chooseStyleMenuItem, clickStyle } from './style-menu.ts';
import { untilValue } from './timing.ts';

const GIRL = 'builtin:character.horns';
const CAT = 'builtin:character.ink';
const ROW = '[data-studio="style-folder"]';
const INSTALL = 'dialog[data-dialog="style-pack-install"]';

/** Where the second clip begins and the exported part ends, ms after the start of the play. */
const CUT_MS = 2000;
const SPAN_MS = 4000;

let app: PreviewApp;
let page: Page;
let work: string;
let from = 0;
let first: string;
let second: string;
/** The picture without a character: a style draws nothing until its pictures have loaded. */
let empty: string;

async function edit(change: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

const characters = () => savedClipIdsOfType(page, 'character');
const styleOf = async (id: string): Promise<string> => (await savedElementClip(page, id)).styleId;
const ofFirst = (): Promise<string> => previewHash(page, from + 1000);
const ofSecond = (): Promise<string> => previewHash(page, from + CUT_MS + 1000);

const shows = (picture: () => Promise<string>, wanted: string): Promise<string> =>
  untilValue(picture, (now) => now === wanted);
const showsOther = (picture: () => Promise<string>, than: string): Promise<string> =>
  untilValue(picture, (now) => now !== than && now !== empty);

async function setOption(clip: string, key: string, value: string): Promise<void> {
  await edit({ op: 'setLook', clips: [clip], option: { key, value } });
  await untilValue(
    async () => (await savedElementClip(page, clip)).options[key],
    (now) => now === value,
  );
}

async function pickStyle(style: string): Promise<void> {
  await clickStyle(page, style);
  await untilValue(
    () => styleOf(first),
    (now) => now === style,
  );
}

beforeAll(async () => {
  app = await launchWithLongMap();
  ({ page } = app);
  work = await mkdtemp(path.join(app.launched.tempDir, 'characters-'));
  await openStudioWith(
    page,
    true,
    (saved) => onFrameGrid(playStart(saved.project.timeline)),
    (project, start) => {
      project.inOut = { in: start, out: start + SPAN_MS };
    },
  );
  from = onFrameGrid(playStart((await savedProject(page)).project.timeline));
  empty = await ofFirst();
  await edit({ op: 'addElement', type: 'character', at: from });
  const cat = await showsOther(ofFirst, empty);
  const [whole] = await untilValue(characters, (ids) => ids.length === 1);
  await edit({ op: 'setLook', clips: [whole!], styleId: GIRL });
  await edit({ op: 'split', clips: [whole!], at: from + CUT_MS, alone: true });
  const ids = await untilValue(characters, (now) => now.length === 2);
  const clips = await Promise.all(ids.map((id) => savedElementClip(page, id)));
  [first, second] = clips.sort((a, b) => a.start - b.start).map(({ id }) => id) as [string, string];
  await selectClip(page, first);
  await showsOther(ofFirst, cat);
}, 180_000);

afterAll(async () => {
  await app?.launched.close();
});

describe('two clips of the girl', () => {
  it('have colours of their own', async () => {
    const before = [await ofFirst(), await ofSecond()];
    await setOption(first, 'hair', '#2f7de0');
    expect(await ofFirst()).not.toBe(before[0]);
    expect(await ofSecond()).toBe(before[1]);
    expect((await savedElementClip(page, second)).options.hair).not.toBe('#2f7de0');
  });

  it('have a device of their own, and draw the tablet as before once it is back', async () => {
    const before = [await ofFirst(), await ofSecond()];
    await setOption(second, 'device', 'mouse');
    await showsOther(ofSecond, before[1]!);
    expect(await ofFirst()).toBe(before[0]);
    await setOption(second, 'device', 'tablet');
    await shows(ofSecond, before[1]!);
  });
});

describeWithFfmpeg('an export of the girl', () => {
  it('draws what the preview draws, bit for bit, with the tablet and with the mouse', async () => {
    const tablet = await ofSecond();
    await setOption(second, 'device', 'mouse');
    await showsOther(ofSecond, tablet);
    const at = (ms: number): number => Math.round(ms / FRAME_MS) * FRAME_MS;
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'girl first clip', at: at(1000) },
        { name: 'girl first clip later', at: at(1700) },
        { name: 'girl second clip', at: at(2600) },
        { name: 'girl second clip later', at: at(3500) },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(4);
    expect(app.render.errors).toEqual([]);
    await setOption(second, 'device', 'tablet');
    await shows(ofSecond, tablet);
  }, 300_000);
});

describe('the change of Style between the girl and the cat', () => {
  it('draws the other for that clip alone, and the girl in her own colours again', async () => {
    const other = await ofSecond();
    const blue = await ofFirst();
    await pickStyle(CAT);
    const cat = await showsOther(ofFirst, blue);
    await pickStyle(GIRL);
    expect(await showsOther(ofFirst, cat)).not.toBe(blue);
    expect((await savedElementClip(page, first)).options.hair).toBe(
      (await savedElementClip(page, second)).options.hair,
    );
    expect(await ofSecond()).toBe(other);
  });
});

describe('a folder made from the style of the girl', () => {
  let folder: string;
  let girl: string;
  let other: string;
  const picture = (): string => path.join(folder, 'images', 'face.png');
  const version = (text: string) =>
    untilValue(
      async () =>
        (await page.locator('[data-studio="folder-version"]').count()) > 0 &&
        (await page.locator('[data-studio="folder-version"]').innerText()),
      (now) => now === text,
      { timeoutMs: 60_000 },
    );
  const problems = () => page.locator('[data-studio="folder-problems"] .studio-problem');

  it('has her pictures, and draws the same', async () => {
    girl = await ofFirst();
    other = await ofSecond();
    folder = path.join(work, 'my-girl');
    await answerSaveDialog(app.launched.app, folder);
    await chooseStyleMenuItem(page, 'new-style-folder');
    await page.click('dialog[data-dialog="new-style-folder"] [data-action="create"]');
    await page.waitForSelector(ROW);
    await version('Version 1 of 1');
    expect(await styleOf(first)).toMatch(/^draft-[0-9a-f]{16}:character\./);
    expect((await stat(picture())).size).toBeGreaterThan(1000);
    await shows(ofFirst, girl);
  });

  it('is saved as a file that draws the same once installed', async () => {
    const file = path.join(work, 'girl.ordstyle');
    await answerSaveDialog(app.launched.app, file);
    await page.click('[data-studio="folder-save-as"]');
    await untilValue(
      () =>
        readFile(file).then(
          (bytes) => bytes.subarray(0, 2).toString('latin1'),
          () => '',
        ),
      (magic) => magic === 'PK',
    );
    await selectClip(page, second);
    await answerImportDialog(app.launched.app, [file]);
    await chooseStyleMenuItem(page, 'import-style-pack');
    await page.click(`${INSTALL} [data-action="confirm"]`);
    await untilValue(
      () => styleOf(second),
      (style) => style.startsWith('mine:character.'),
    );
    await shows(ofSecond, other);
    await selectClip(page, first);
    await page.waitForSelector(ROW);
  });

  it('draws a picture that was replaced, by one of another size too, in that clip alone', async () => {
    const whole = await readFile(picture());
    await writeFile(picture(), solidPng(64, 40, [40, 200, 90, 255]));
    await version('Version 2 of 2');
    await showsOther(ofFirst, girl);
    expect(await ofSecond()).toBe(other);
    await writeFile(picture(), whole);
    await version('Version 3 of 3');
    await shows(ofFirst, girl);
  });

  it('keeps what is drawn while a picture is broken or gone, and says which', async () => {
    const whole = await readFile(picture());
    for (const spoil of [() => writeFile(picture(), 'not a picture'), () => rm(picture())]) {
      await spoil();
      await problems().first().waitFor({ timeout: 60_000 });
      expect(await problems().first().innerText()).toContain('images/face.png');
      expect(await ofFirst()).toBe(girl);
      await writeFile(picture(), whole);
      await untilValue(
        () => problems().count(),
        (count) => count === 0,
        { timeoutMs: 60_000 },
      );
    }
  });
});
