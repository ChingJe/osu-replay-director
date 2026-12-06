// End-to-end check of the skin of a results card's mod icons, in the running studio on a synthetic
// map played by Auto with the mods HD and NF, and two skins made at test time (one has the icon of
// HD, drawn with transparent edges; the other has no mod icon at all):
//  - a results card has a Mod icons row, as a leaderboard clip in the Arc look has;
//  - the card split in two: choosing a skin for the first half changes its picture and leaves the
//    second half's picture and stored fields as they were (the other half is another clip);
//  - a leaderboard clip and a results card selected together: the row reads Mixed when they
//    differ, one choice goes to both, and one undo takes it back from both;
//  - an export of the same frames draws the icons as the preview does, bit for bit.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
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
import { comparePreviewWithExport, onFrameGrid, previewHash } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** Where the exported range starts: the card's first frame. */
let from = 0;

/** The part of the card that is exported, ms. */
const SPAN_MS = 2000;
const CUT_MS = 1000;
const ICON_SKIN = 'Icon Skin';
const PLAIN_SKIN = 'Plain Skin';

const ROW = '[data-studio="inspector"] [data-prop="modIcons"]';
const SELECT = `${ROW} [data-select="clip-mod-icons"]`;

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

/** The results cards of a saved time line, in time order. */
function cards(timeline: EditTimeline): SceneClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results')
    .sort((a, b) => a.start - b.start);
}

/** The leaderboard clips of a saved time line. */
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

/**
 * Selects the clip `id` with a click at a place of it that is free: a transition covers the start
 * or the end of a card, and the ruler's header can cover the clip of a track scrolled under it.
 * `modifiers` are held for the click.
 */
async function clickFreeSpot(id: string, modifiers: ('Control' | 'Shift')[] = []): Promise<void> {
  const clip = page.locator(`[data-clip="${id}"]`).first();
  const box = (await clip.boundingBox())!;
  let lastError: unknown = null;
  for (const share of [0.5, 0.3, 0.7, 0.15, 0.85]) {
    const position = { x: Math.max(2, box.width * share), y: box.height / 2 };
    try {
      await clip.click({ modifiers, position, trial: true, timeout: 2000 });
      await clip.click({ modifiers, position });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`No free place to click the clip ${id}`, { cause: lastError });
}

const clearSelection = (): Promise<void> => clearSelectionOf(page);
const settle = (): Promise<unknown> => settleOf(page);

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await fakeOnlineAnswers(launched, {});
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
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  const [card] = cards((await savedProject(page)).project.timeline);
  if (card === undefined) throw new Error('The project has no results card');
  expect(card.duration).toBeGreaterThan(SPAN_MS + 200);
  from = onFrameGrid(card.start);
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

describe('the Mod icons row of a results card', () => {
  let first: SceneClip;
  let second: SceneClip;
  let inFirst = 0;
  let inSecond = 0;

  it('is there, with the clip’s own tooltip, and says Text badges until a skin is chosen', async () => {
    const [card] = cards(await savedTimeline(page));
    await clickClip(page, card!.id);
    await waitForInspector(page, [card!.id]);
    await page.waitForSelector(ROW);
    expect(await page.getAttribute(ROW, 'data-tip')).toBe(
      'Draw each mod with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the clip’s own choice: changing the gameplay clip’s skin does not change it.',
    );
    expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Text badges');
  });

  it('draws the chosen skin’s icons in that card alone, and no other card follows it', async () => {
    const [card] = cards(await savedTimeline(page));
    await edit({ op: 'split', clips: [card!.id], at: from + CUT_MS, alone: false });
    [first, second] = cards(await savedWhen(page, (t) => cards(t).length === 2)) as [
      SceneClip,
      SceneClip,
    ];
    inFirst = from + CUT_MS / 2;
    inSecond = from + CUT_MS + CUT_MS / 2;
    await clearSelection();
    await settle();
    const firstBadges = await previewHash(page, inFirst);
    const secondBadges = await previewHash(page, inSecond);
    const iconSkin = await skinIdOf(ICON_SKIN);

    await clickFreeSpot(first.id);
    await waitForInspector(page, [first.id]);
    await chooseModIcons(iconSkin);
    // The skin's icons are read before the picture is looked at.
    await waitForModIcons(page, 'some');
    const after = cards(await savedWhen(page, (t) => cards(t)[0]!.skinId === iconSkin));
    // The other card keeps its stored fields: it has no skin at all.
    expect(Object.hasOwn(after[1]!, 'skinId')).toBe(false);
    expect(JSON.stringify(after[1])).toBe(JSON.stringify(second));
    await clearSelection();
    await settle();
    expect(await previewHash(page, inSecond)).toBe(secondBadges);
    // The icons are loaded as they are used: the picture settles on them.
    await settle();
    expect(await previewHash(page, inFirst)).not.toBe(firstBadges);
    const shown = await page.evaluate(() => window.__ordTestPreview!.png());
    await mkdir(screenshotDir, { recursive: true });
    await writeFile(
      path.join(screenshotDir, 'mod-icons-results-first-half.png'),
      Buffer.from(shown!.split(',')[1]!, 'base64'),
    );
  });

  it('draws the text badges, as with no skin, for a skin with no mod icon', async () => {
    const [firstNow] = cards(await savedTimeline(page));
    await edit({ op: 'setModIcons', clips: [firstNow!.id], skinId: null });
    await clickFreeSpot(firstNow!.id);
    await waitForInspector(page, [firstNow!.id]);
    await waitForModIcons(page, 'text');
    await clearSelection();
    await settle();
    const badges = await previewHash(page, inFirst);
    await clickFreeSpot(firstNow!.id);
    await waitForInspector(page, [firstNow!.id]);
    await edit({ op: 'setModIcons', clips: [firstNow!.id], skinId: await skinIdOf(PLAIN_SKIN) });
    // The skin's files are read: it has no icon, and the badges stay the text ones.
    await waitForModIcons(page, 'none');
    await clearSelection();
    await settle();
    expect(await previewHash(page, inFirst)).toBe(badges);
  });

  it('reads Mixed for a leaderboard clip and a card that differ, one choice goes to both, one undo takes it back', async () => {
    const [board] = boards(await savedTimeline(page));
    await edit({ op: 'setLook', clips: [board!.id], styleId: 'builtin:leaderboard.arc' });
    const iconSkin = await skinIdOf(ICON_SKIN);
    const plain = await skinIdOf(PLAIN_SKIN);
    await edit({ op: 'setModIcons', clips: [board!.id], skinId: plain });
    await edit({ op: 'setModIcons', clips: [second.id], skinId: iconSkin });
    await clickClip(page, board!.id);
    await waitForInspector(page, [board!.id]);
    await clickFreeSpot(second.id, ['Control']);
    await page.waitForSelector(ROW);
    expect(await page.getAttribute(ROW, 'data-mixed')).toBe('true');
    expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Mixed');
    await chooseModIcons(iconSkin);
    const both = await savedWhen(
      page,
      (t) =>
        boards(t)[0]!.skinId === iconSkin &&
        cards(t).every((c, i) => i === 0 || c.skinId === iconSkin),
    );
    expect(boards(both)[0]!.skinId).toBe(iconSkin);
    expect(cards(both)[1]!.skinId).toBe(iconSkin);
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen(page, (t) => boards(t)[0]!.skinId === plain);
    expect(cards(undone)[1]!.skinId).toBe(iconSkin);
    expect(boards(undone)[0]!.skinId).toBe(plain);
  });
});

describeWithFfmpeg('the icons of a card in an export', () => {
  it('are drawn as the preview draws them, bit for bit, in both cards', async () => {
    const iconSkin = await skinIdOf(ICON_SKIN);
    const [one, two] = cards(await savedTimeline(page));
    await edit({ op: 'setModIcons', clips: [one!.id, two!.id], skinId: iconSkin });
    // Both cards draw from one skin: once the selected card's row says it is read, both can draw it.
    await clickFreeSpot(one!.id);
    await waitForInspector(page, [one!.id]);
    await waitForModIcons(page, 'some');
    await clearSelection();
    await settle();
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN_MS,
      scenarios: [
        { name: 'first card', at: CUT_MS / 2 },
        { name: 'second card', at: CUT_MS + CUT_MS / 2 },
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
