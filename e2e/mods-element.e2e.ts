// End-to-end checks of the mods element in the running studio, on a synthetic map played by Auto
// with the mods HD and DT at 1.30×, and two skins made at test time (one has the icon of HD):
//  - a new project has no Mods element, and the Elements tab lists it; adding it puts a clip in
//    Arc with no box of its own, and what it draws is in its place in the right column;
//  - its looks draw it differently, Speed and Align change the picture, and the Inspector
//    has rows for them and for Mod icons;
//  - the Mod icons choice draws the skin's icon for HD and a badge for DT, and Text badges
//    brings back the picture there was;
//  - two Mods clips are independent: editing A leaves B's stored fields and picture as they were;
//  - an export draws the same frames as the preview, bit for bit.
// The pictures of each look, at their natural place and enlarged, are saved for a look.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { waitForInspector } from './inspector.ts';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { ICON_SKIN, importIconSkins } from './mod-icons-skins.ts';
import {
  waitForModIcons,
  clearSelection as clearSelectionOf,
  settle as settleOf,
} from './mod-icons-wait.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  previewPixels,
} from './preview-rig.ts';
import type { Bounds } from './preview-rig.ts';
import { waitForPlayback } from './player.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** Where the exported range starts, ms. */
let from = 0;
/** The part of the video that is exported, ms. */
const SPAN_MS = 4000;
/** Where the pictures of the looks are kept for a look, besides the test results. */
const SHOTS = path.join(screenshotDir, 'mods-element');

const INSPECTOR = '[data-studio="inspector"]';
const ICONS_ROW = `${INSPECTOR} [data-prop="modIcons"]`;
const ICONS_SELECT = `${ICONS_ROW} [data-select="clip-mod-icons"]`;
/** The natural box of the element in the 1920 by 1080 frame. */
const BOX = { x: 1604, y: 206, width: 296, height: 40 } as const;

const modsOf = (timeline: EditTimeline): ElementClip[] =>
  timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'mods')
    .sort((a, b) => a.start - b.start);

async function edit(change: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

const clearSelection = (): Promise<void> => clearSelectionOf(page);
const settle = (): Promise<unknown> => settleOf(page);

/** Where two pictures of 1920 by 1080 differ: the box of the pixels that are not the same; null when none. */
function differing(a: Buffer, b: Buffer): Bounds | null {
  let box: Bounds | null = null;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue;
    const pixel = i / 4;
    const x = pixel % 1920;
    const y = Math.floor(pixel / 1920);
    box =
      box === null
        ? { left: x, top: y, right: x, bottom: y }
        : {
            left: Math.min(box.left, x),
            top: Math.min(box.top, y),
            right: Math.max(box.right, x),
            bottom: Math.max(box.bottom, y),
          };
  }
  return box;
}

/** Saves the preview at `ms` as a PNG, whole and cut to the element enlarged, under `name`. */
async function shoot(ms: number, name: string): Promise<void> {
  await clearSelection();
  await settle();
  await previewHash(page, ms);
  const whole = (await page.evaluate(() => window.__ordTestPreview!.png()))!;
  await mkdir(SHOTS, { recursive: true });
  await writeFile(path.join(SHOTS, `${name}.png`), Buffer.from(whole.split(',')[1]!, 'base64'));
}

/** Chooses the option `value` ('' is Text badges) of the Mod icons row. */
async function chooseModIcons(value: string): Promise<void> {
  await waitForInspector(page);
  await page.click(`${ICONS_SELECT} .select__btn`, { timeout: 10_000 });
  await page.click(`${ICONS_SELECT} [role="option"][data-value="${value}"]`, { timeout: 10_000 });
}

describe('the mods element', () => {
  beforeAll(async () => {
    ({ launched, page, render } = await launchWithLongMap());
    // The play is Auto's, with HD and DT at 1.30×.
    await page.click('[data-subtab="auto"]');
    await page.click('[data-auto-mod="HD"]');
    await page.click('[data-auto-mod="DT"]');
    await page.$eval('[data-field="auto-speed"]', (input) => {
      (input as HTMLInputElement).value = '1.3';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await importIconSkins(launched);
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    const first = structuredClone((await savedProject(page)).project) as SavedProjectData;
    from = onFrameGrid(playStart(first.timeline));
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

  /** The picture of the play before the element is in the video, a second in. */
  let without: Buffer;
  let clipId = '';
  const at = (): number => from + 1000;

  it('is not in the video of a new project, and the Elements tab lists it', async () => {
    expect(modsOf(await savedTimeline(page))).toHaveLength(0);
    without = await previewPixels(page, at());
    await page.click('[data-tab="elements"]');
    const row = '[data-studio="library"] [data-add="mods"]';
    await page.waitForSelector(row);
    expect(await page.textContent(row)).toContain('Mods');
  });

  it('is added in Arc with no box of its own, and draws in the right column above the keys', async () => {
    await page.dblclick('[data-studio="library"] [data-add="mods"]');
    const [clip] = modsOf(await savedWhen(page, (timeline) => modsOf(timeline).length === 1));
    clipId = clip!.id;
    expect(clip).toMatchObject({
      styleId: 'builtin:mods.arc',
      transform: { rect: null },
      options: { speed: true, align: 'right' },
    });
    await clearSelection();
    await settle();
    const withIt = await previewPixels(page, at());
    const box = differing(without, withIt);
    expect(box).not.toBeNull();
    // Everything that changed is in the element's box (a shadow of 3 px reaches past it).
    expect(box!.left).toBeGreaterThanOrEqual(BOX.x - 4);
    expect(box!.right).toBeLessThanOrEqual(BOX.x + BOX.width + 4);
    expect(box!.top).toBeGreaterThanOrEqual(BOX.y - 4);
    expect(box!.bottom).toBeLessThanOrEqual(BOX.y + BOX.height + 4);
    // The mods stand at the right edge of the box, where Align's default keeps them.
    expect(box!.right).toBeGreaterThan(BOX.x + BOX.width - 12);
    await shoot(at(), 'arc-with-speed');
  });

  it('has rows for Speed, Align and Mod icons in the Inspector', async () => {
    await clickClip(page, clipId);
    await waitForInspector(page, [clipId]);
    await page.waitForSelector(`${INSPECTOR} [data-prop="option:speed"]`);
    await page.waitForSelector(`${INSPECTOR} [data-prop="option:align"]`);
    await page.waitForSelector(ICONS_ROW);
    const text = (await page.textContent(INSPECTOR)) ?? '';
    expect(text).toContain('Speed');
    expect(text).toContain('Align');
  });

  it('draws each of the looks differently, and Speed and Align change the picture', async () => {
    await clearSelection();
    const pictures = new Map<string, string>();
    for (const look of LOOK_IDS) {
      await edit({ op: 'setLook', clips: [clipId], styleId: `builtin:mods.${look}` });
      await settle();
      pictures.set(look, await previewHash(page, at()));
      await shoot(at(), `${look}-with-speed`);
    }
    expect(new Set(pictures.values()).size).toBe(LOOK_IDS.length);
    await edit({ op: 'setLook', clips: [clipId], styleId: 'builtin:mods.arc' });
    await settle();
    const normal = await previewHash(page, at());
    await edit({ op: 'setLook', clips: [clipId], option: { key: 'speed', value: false } });
    await settle();
    expect(await previewHash(page, at())).not.toBe(normal);
    await edit({ op: 'setLook', clips: [clipId], option: { key: 'speed', value: true } });
    await edit({ op: 'setLook', clips: [clipId], option: { key: 'align', value: 'left' } });
    await settle();
    expect(await previewHash(page, at())).not.toBe(normal);
    await shoot(at(), 'arc-left');
    await edit({ op: 'setLook', clips: [clipId], option: { key: 'align', value: 'right' } });
    await settle();
    expect(await previewHash(page, at())).toBe(normal);
  });

  it('draws the skin’s icon for HD and a badge for DT, and Text badges brings the picture back', async () => {
    await clearSelection();
    const badges = await previewHash(page, at());
    const skin = (await invoke(page, 'library.listSkins', {})).find(
      (s) => s.name === ICON_SKIN,
    )!.id;
    await clickClip(page, clipId);
    await waitForInspector(page, [clipId]);
    await chooseModIcons(skin);
    await waitForModIcons(page, 'some');
    await clearSelection();
    await settle();
    expect(await previewHash(page, at())).not.toBe(badges);
    await shoot(at(), 'arc-skin-icons');
    await clickClip(page, clipId);
    await waitForInspector(page, [clipId]);
    await chooseModIcons('');
    await waitForModIcons(page, 'text');
    await clearSelection();
    await settle();
    expect(await previewHash(page, at())).toBe(badges);
  });

  it('keeps each clip’s own settings: editing one of two leaves the other as it was', async () => {
    const [only] = modsOf(await savedTimeline(page));
    await edit({ op: 'split', clips: [only!.id], at: from + 2000, alone: false });
    const [one, two] = modsOf(await savedWhen(page, (timeline) => modsOf(timeline).length === 2));
    await clearSelection();
    await settle();
    const inFirst = from + 1000;
    const inSecond = from + 3000;
    const firstBefore = await previewHash(page, inFirst);
    const secondBefore = await previewHash(page, inSecond);
    // A style is chosen with its options at their defaults, so it comes first.
    await edit({ op: 'setLook', clips: [one!.id], styleId: 'builtin:mods.block' });
    await edit({ op: 'setLook', clips: [one!.id], option: { key: 'speed', value: false } });
    await edit({ op: 'setLook', clips: [one!.id], option: { key: 'align', value: 'left' } });
    await settle();
    const [a, b] = modsOf(
      await savedWhen(page, (timeline) => modsOf(timeline)[0]!.styleId !== two!.styleId),
    );
    expect(b).toEqual(two);
    expect(a!.options).toMatchObject({ align: 'left' });
    expect(await previewHash(page, inSecond)).toBe(secondBefore);
    expect(await previewHash(page, inFirst)).not.toBe(firstBefore);
  });

  describeWithFfmpeg('in an export', () => {
    it('is drawn as the preview draws it, bit for bit, in both clips', async () => {
      const { unequal, identical } = await comparePreviewWithExport(page, from, {
        span: SPAN_MS,
        scenarios: [
          { name: 'first clip', at: 1000 },
          { name: 'second clip', at: 3000 },
        ],
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(2);
      expect(render.errors).toEqual([]);
    }, 900_000);
  });
});

describeWithFfmpeg('the mods element of a stable replay', () => {
  let app: LaunchedApp;

  beforeAll(async () => {
    app = await launchApp();
    page = app.page;
    await page.setViewportSize({ width: 1920, height: 1080 });
    const osu = syntheticOsuFile('click.wav');
    const picked = path.join(app.tempDir, 'picked');
    await mkdir(picked, { recursive: true });
    const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
    const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
    await writeFile(
      set,
      makeZip([
        { name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu', data: osu },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    // Stable's bit for Hidden: the replay has no Classic of its own to write.
    await writeFile(replay, syntheticReplayFile(osu, { modsBits: 8 }));
    await answerImportDialog(app.app, [set, replay]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#detail [data-replay]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('draws the replay’s one mod and no Classic, in the box above the keys', async () => {
    const timeline = await savedTimeline(page);
    const ms = onFrameGrid(playStart(timeline)) + 1000;
    await settle();
    const without = await previewPixels(page, ms);
    await page.click('[data-tab="elements"]');
    await page.dblclick('[data-studio="library"] [data-add="mods"]');
    await savedWhen(page, (line) => modsOf(line).length === 1);
    await clearSelection();
    await settle();
    const box = differing(without, await previewPixels(page, ms));
    expect(box).not.toBeNull();
    expect(box!.left).toBeGreaterThanOrEqual(BOX.x - 4);
    expect(box!.right).toBeLessThanOrEqual(BOX.x + BOX.width + 4);
    expect(box!.top).toBeGreaterThanOrEqual(BOX.y - 4);
    expect(box!.bottom).toBeLessThanOrEqual(BOX.y + BOX.height + 4);
    // One mark (HD, about 47 px wide) and no speed: with Classic there would be a second mark.
    expect(box!.right - box!.left).toBeLessThan(70);
  });
});
