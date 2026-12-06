// End-to-end check of the skin of a clip's mod icons, in the running studio on a synthetic map
// played by Auto with the mods HD and NF, and two skins made at test time (one has the icon of HD,
// drawn with transparent edges; the other has no mod icon at all):
//  - a leaderboard clip in the Arc look has a Mod icons row (and one in the Classic look has none);
//  - the leaderboard clip split in two: choosing a skin for the first half changes its picture and
//    leaves the second half's picture and stored fields as they were (the other half is another
//    clip), and the gameplay clip's skin is not followed;
//  - a skin with no mod icon says so and draws the text badges, as with no skin;
//  - both halves selected: the row reads Mixed when they differ, and a choice goes to both;
//  - the application's own lists (library, inspector's rows) never read a skin's mod icons;
//  - an export of the same frames draws the icons as the preview does, bit for bit.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElementClip, EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePng } from '../packages/builtin-skin/src/png.ts';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, invoke, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  waitForModIcons,
  clearSelection as clearSelectionOf,
  settle as settleOf,
} from './mod-icons-wait.ts';
import { comparePreviewWithExport, onFrameGrid, playStart, previewHash } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let from = 0;
/** What the application asked for that names a mod icon of a skin. */
const iconRequests: string[] = [];

/** The first half of the leaderboard clip is this long, ms. */
const CUT_MS = 2000;
const SPAN_MS = 4000;
const ICON_SKIN = 'Icon Skin';
const PLAIN_SKIN = 'Plain Skin';

const ROW = '[data-studio="inspector"] [data-prop="modIcons"]';
const SELECT = `${ROW} [data-select="clip-mod-icons"]`;
const NOTE = '[data-studio="mod-icons-note"]';
const BACK = '[data-tip="Back to the library"]';
const ROWS_LIST = '[data-studio="inspector"] [data-studio="rows-list"]';

/**
 * Opens what the application lists besides the video: the library's replay and beatmap lists and
 * the online leaderboard tab of a difficulty. None of them draws a skin's mod icon.
 */
async function visitLibraryLists(): Promise<void> {
  await page.click('[data-tab="replays"]');
  await page.waitForSelector('#replay-table');
  await page.click('[data-tab="beatmaps"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#beatmap-sets [data-set-id]');
  await page.click('[data-subtab="online"]');
  await page.waitForSelector('#online-leaderboard');
  await page.click('[data-subtab="auto"]');
}

/** An icon of `width`×`height` pixels with a transparent margin of 10 pixels all around. */
function iconPng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 10; y < height - 10; y++) {
    for (let x = 10; x < width - 10; x++) pixels.set([...rgb, 255], (y * width + x) * 4);
  }
  return encodePng(width, height, pixels);
}

/** The leaderboard clips of a saved time line, in time order. */
function boards(timeline: EditTimeline): ElementClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'leaderboard')
    .sort((a, b) => a.start - b.start);
}

async function skinIdOf(name: string): Promise<string> {
  const skins = await invoke(page, 'library.listSkins', {});
  return skins.find((skin) => skin.name === name)!.id;
}

async function edit(change: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

/** Chooses the option `value` ('' is Text badges) of the Mod icons row, opening the menu again if the panel drew over it. */
async function chooseModIcons(value: string): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    await waitForInspector(page);
    try {
      await page.click(`${SELECT} .select__btn`, { timeout: 5000 });
      await page.click(`${SELECT} [role="option"][data-value="${value}"]`, { timeout: 5000 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`Mod icons ${value} could not be chosen`, { cause: lastError });
}

const clearSelection = (): Promise<void> => clearSelectionOf(page);
const settle = (): Promise<unknown> => settleOf(page);

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await fakeOnlineAnswers(launched, {});
  page.on('request', (request) => {
    if (/selection-mod/i.test(decodeURIComponent(request.url()))) iconRequests.push(request.url());
  });
  // The play is Auto's, with HD and NF: the player's row of the leaderboard lists them.
  await page.click('[data-subtab="auto"]');
  await page.click('[data-auto-mod="HD"]');
  await page.click('[data-auto-mod="NF"]');
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const skins: string[] = [];
  const archives: [string, { name: string; data: Buffer }[]][] = [
    [
      ICON_SKIN,
      [{ name: 'selection-mod-hidden.png', data: Buffer.from(iconPng(88, 64, [250, 190, 40])) }],
    ],
    [PLAIN_SKIN, [{ name: 'cursor.png', data: Buffer.from(iconPng(40, 40, [90, 90, 90])) }]],
  ];
  for (const [name, files] of archives) {
    const file = path.join(picked, `${name}.osk`);
    await writeFile(
      file,
      makeZip([{ name: 'skin.ini', data: `[General]\nName: ${name}\nAuthor: e2e\n` }, ...files]),
    );
    skins.push(file);
  }
  await answerImportDialog(launched.app, skins);
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForFunction(async () => {
    const result = await window.ord?.invoke('library.listSkins', {});
    return (
      result?.ok === true &&
      ['Icon Skin', 'Plain Skin'].every((name) => result.value.some((s) => s.name === name))
    );
  });
  // Before any clip has a skin: the lists of the library read no icon.
  await visitLibraryLists();
  expect(iconRequests).toEqual([]);
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  from = onFrameGrid(playStart((await savedProject(page)).project.timeline));
  // The range of the export is marked in the project, so the studio is opened again on it.
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      project.inOut = { in: from, out: from + SPAN_MS };
    },
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  await settle();
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the Mod icons row of a leaderboard clip', () => {
  let first: ElementClip;
  let second: ElementClip;
  let inFirst = 0;
  let inSecond = 0;

  it('is there for the Arc look and not for the Classic look, which draws no icons', async () => {
    const [board] = boards(await savedTimeline(page));
    await edit({ op: 'setLook', clips: [board!.id], styleId: 'builtin:leaderboard.classic' });
    await clickClip(page, board!.id);
    await waitForInspector(page, [board!.id]);
    expect(await page.locator(ROW).count()).toBe(0);
    await edit({ op: 'setLook', clips: [board!.id], styleId: 'builtin:leaderboard.arc' });
    await waitForInspector(page, [board!.id]);
    await page.waitForSelector(ROW);
    expect(await page.getAttribute(ROW, 'data-tip')).toBe(
      'Draw each mod with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the clip’s own choice: changing the gameplay clip’s skin does not change it.',
    );
    expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Text badges');
    // The Rows list of the Inspector reads none of a skin's mod icons either.
    await page.waitForSelector(ROWS_LIST);
    // The application's own screens read none of a skin's mod icons.
    expect(iconRequests).toEqual([]);
  });

  it('draws the chosen skin’s icons in that clip alone, and no other clip follows it', async () => {
    const [board] = boards(await savedTimeline(page));
    await edit({ op: 'split', clips: [board!.id], at: from + CUT_MS, alone: false });
    [first, second] = boards(await savedWhen(page, (t) => boards(t).length === 2)) as [
      ElementClip,
      ElementClip,
    ];
    inFirst = from + CUT_MS / 2;
    inSecond = from + CUT_MS + CUT_MS / 2;
    await clearSelection();
    await settle();
    const firstBadges = await previewHash(page, inFirst);
    const secondBadges = await previewHash(page, inSecond);
    const iconSkin = await skinIdOf(ICON_SKIN);

    await clickClip(page, first.id);
    await waitForInspector(page, [first.id]);
    await chooseModIcons(iconSkin);
    // The skin's icons are read before the picture is looked at.
    await waitForModIcons(page, 'some');
    const after = boards(await savedWhen(page, (t) => boards(t)[0]!.skinId === iconSkin));
    // The other clip keeps its stored fields: it has no skin at all.
    expect(Object.hasOwn(after[1]!, 'skinId')).toBe(false);
    expect(JSON.stringify(after[1])).toBe(JSON.stringify(second));
    await clearSelection();
    await settle();
    expect(await previewHash(page, inSecond)).toBe(secondBadges);
    // The icons are loaded as they are used: the picture settles on them.
    await settle();
    expect(await previewHash(page, inFirst)).not.toBe(firstBadges);
    // The picture, for a look at the icons (test-results/e2e).
    const shown = await page.evaluate(() => window.__ordTestPreview!.png());
    await mkdir(screenshotDir, { recursive: true });
    await writeFile(
      path.join(screenshotDir, 'mod-icons-first-half.png'),
      Buffer.from(shown!.split(',')[1]!, 'base64'),
    );
    // The skin is the clip's own choice: the application read the one icon the skin has for it.
    expect(iconRequests.length).toBeGreaterThan(0);
    expect(iconRequests.every((url) => url.includes('selection-mod-hidden'))).toBe(true);

    // The gameplay clip's skin is another setting: changing it changes no clip's icons.
    const play = (await savedTimeline(page)).video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'playfield')!;
    await edit({ op: 'setPlayfieldLook', clips: [play.id], patch: { skinId: 'builtin:flat' } });
    const kept = boards(await savedWhen(page, (t) => boards(t).length === 2));
    expect(kept.map((clip) => clip.skinId)).toEqual([iconSkin, undefined]);
  });

  it('says so when the skin has no mod icon, and draws the text badges', async () => {
    const [firstNow] = boards(await savedTimeline(page));
    await edit({ op: 'setModIcons', clips: [firstNow!.id], skinId: null });
    await clickClip(page, firstNow!.id);
    await waitForInspector(page, [firstNow!.id]);
    await waitForModIcons(page, 'text');
    await clearSelection();
    await settle();
    const badges = await previewHash(page, inFirst);
    await clickClip(page, firstNow!.id);
    await waitForInspector(page, [firstNow!.id]);
    await chooseModIcons(await skinIdOf(PLAIN_SKIN));
    // The skin's files are read: it has no icon, and the badges stay the text ones.
    await waitForModIcons(page, 'none');
    await page.waitForSelector(`${NOTE}:not([hidden])`, { timeout: 30_000 });
    expect(await page.textContent(NOTE)).toBe('This skin has no mod icons');
    await clearSelection();
    await settle();
    expect(await previewHash(page, inFirst)).toBe(badges);
  });

  it('reads Mixed for two clips that differ, and a choice goes to both', async () => {
    await clickClip(page, second.id);
    await page
      .locator(`[data-clip="${first.id}"]`)
      .first()
      .click({ modifiers: ['Control'] });
    await page.waitForSelector(ROW);
    expect(await page.getAttribute(ROW, 'data-mixed')).toBe('true');
    expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Mixed');
    const iconSkin = await skinIdOf(ICON_SKIN);
    await chooseModIcons(iconSkin);
    const both = boards(
      await savedWhen(page, (t) => boards(t).every((c) => c.skinId === iconSkin)),
    );
    expect(both.map((clip) => clip.skinId)).toEqual([iconSkin, iconSkin]);
    // One undo gives both clips their earlier choice back.
    await page.keyboard.press('Control+KeyZ');
    const undone = boards(await savedWhen(page, (t) => boards(t)[1]!.skinId === undefined));
    expect(undone.map((clip) => clip.skinId)).toEqual([await skinIdOf(PLAIN_SKIN), undefined]);
  });
});

describeWithFfmpeg('the icons in an export', () => {
  it('are drawn as the preview draws them, bit for bit, in both clips', async () => {
    const iconSkin = await skinIdOf(ICON_SKIN);
    const [one, two] = boards(await savedTimeline(page));
    await edit({ op: 'setModIcons', clips: [one!.id, two!.id], skinId: iconSkin });
    // Both clips draw from one skin: once the selected clip's row says it is read, both can draw it.
    await clickClip(page, one!.id);
    await waitForInspector(page, [one!.id]);
    await waitForModIcons(page, 'some');
    await clearSelection();
    await settle();
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'first clip', at: CUT_MS / 2 },
        { name: 'second clip', at: CUT_MS + CUT_MS / 2 },
      ],
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(2);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('the application’s own lists, with clips that have a skin', () => {
  it('read no icon: the Inspector’s Rows and the library’s lists', async () => {
    const iconSkin = await skinIdOf(ICON_SKIN);
    const [one, two] = boards(await savedTimeline(page));
    await edit({ op: 'setModIcons', clips: [one!.id, two!.id], skinId: iconSkin });
    await clickClip(page, one!.id);
    await waitForInspector(page, [one!.id]);
    await waitForModIcons(page, 'some');
    await clearSelection();
    await settle();
    // The video drew the icons, and the icons are in the store: the requests so far are its own.
    const drawn = iconRequests.length;
    expect(drawn).toBeGreaterThan(0);
    await clickClip(page, one!.id);
    await waitForInspector(page, [one!.id]);
    await page.waitForSelector(ROWS_LIST);
    await page.click(BACK);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await visitLibraryLists();
    expect(iconRequests.length).toBe(drawn);
    expect(iconRequests.every((url) => url.includes('selection-mod-hidden'))).toBe(true);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
