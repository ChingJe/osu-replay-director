// Layout presets and styles for the two shapes of video, on a synthetic map played by Auto.
// The vertical project's file is written by hand, to start from a time line the test knows.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_PACKS,
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  REFERENCE_FRAMES,
  layoutPresetOfShape,
} from '@ord/core';
import type { FrameShape, LayoutPreset, StoredLayoutPreset } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, LayoutPresetTracks } from '@ord/core/edit';
import { newFolder } from '@ord/core/style-commands';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VERTICAL_LOOKS } from '../packages/core/test/vertical-fixtures.ts';
import { makePng } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import { stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';
import { answerImportDialog, invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { layoutPresetNamed, savedProject, savedProjectWhen } from './saved.ts';
import { answerSaveDialog } from './save-dialog.ts';
import {
  VERTICAL_START_ROW,
  chooseStart,
  closeSettings,
  openSettings,
} from './settings-start-rows.ts';
import { saveShot, saveShotOf } from './shots.ts';
import { selectClip } from './studio-elements.ts';
import { chooseStyleMenuItem, setStylesOpen } from './style-menu.ts';

const SCALE = 0.5625;
const TOP = 656.25;
/** The side of the squares whose mean colours are compared, in pixels of the horizontal frame. */
const SQUARE = 60;
/**
 * How far the mean colour of a square may be off, of 255: texts and thin lines are drawn again at
 * the smaller size and not shrunk as pictures, so their edges fall on other pixels.
 */
const SQUARE_TOLERANCE = 14;
/** The same for the mean of all squares: the picture as a whole is the same. */
const MEAN_TOLERANCE = 2;

/** Built-in layout presets with every way an element is placed: boxes of its own, and the skin's places. */
const LOOKS = ['builtin:showcase', 'builtin:stable-plus'] as const;

/** The added texts above and below the picture. */
const TEXTS = [
  { x: 72, y: 230, width: 936, height: 370 },
  { x: 200, y: 1313, width: 680, height: 220 },
];
/** What is left of the frame above and below the picture with nothing but the blurred background. */
const BACKDROP = [
  { x: 0, y: 0, width: 1080, height: 150 },
  { x: 0, y: 1560, width: 1080, height: 360 },
];

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const partsOf = (look: string): [string, Box][] =>
  ['mapInfo', 'playerInfo', 'combo', 'pp'].map((type) => {
    const { manifest } = BUILTIN_PACKS.find(
      (pack) => pack.manifest.id === `builtin:${type}.${look}-vertical`,
    )!;
    return [type, { ...manifest.place, ...manifest.box }];
  });

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

/** Opens the project of the play again as one of `shape`. */
async function reopenAs(shape: FrameShape): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    ({ timeline }) => {
      if (shape === 'vertical') timeline.shape = shape;
      else delete timeline.shape;
    },
  );
  await page.click('[data-tab="layouts"]');
}

function saveTracks(name: string, tracks: LayoutPresetTracks): Promise<StoredLayoutPreset> {
  const layoutPreset: LayoutPreset = {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name,
      author: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      appVersion: '0.3.0',
      description: null,
      baseLayoutPreset: null,
    },
    parts: { tracks },
    assets: [],
    stylePacks: [],
  };
  return invoke(page, 'layoutPresets.save', { id: null, layoutPreset });
}

/** Applies the layout preset of the row `id`, and gives the time line it made. */
async function applyRow(id: string): Promise<EditTimeline> {
  await page.click(`[data-layout-preset="${id}"]`);
  await page.waitForSelector(`[data-layout-preset="${id}"][aria-pressed="true"]`);
  const { project } = await savedProjectWhen(page, (saved) => saved.project.layoutPresetId === id);
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  return project.timeline;
}

/** The mean colour of the part of an RGBA picture `width` wide, its edges counted by how much of a pixel is in it. */
function meanOf(pixels: Buffer, width: number, box: Box): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  const share = (at: number, from: number, to: number): number =>
    Math.min(at + 1, to) - Math.max(at, from);
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  for (let y = Math.floor(box.y); y < bottom; y++) {
    for (let x = Math.floor(box.x); x < right; x++) {
      const weight = share(x, box.x, right) * share(y, box.y, bottom);
      const at = (y * width + x) * 4;
      for (const channel of [0, 1, 2] as const) sum[channel] += pixels[at + channel]! * weight;
    }
  }
  const area = box.width * box.height;
  return [sum[0] / area, sum[1] / area, sum[2] / area];
}

/** How the middle of an upright frame differs from the horizontal frame it shows, square by square. */
function differenceOf(horizontal: Buffer, vertical: Buffer): { worst: number; mean: number } {
  let worst = 0;
  let sum = 0;
  let count = 0;
  for (let y = 0; y < 1080; y += SQUARE) {
    for (let x = 0; x < 1920; x += SQUARE) {
      const side = SQUARE * SCALE;
      const before = meanOf(horizontal, 1920, { x, y, width: SQUARE, height: SQUARE });
      const box = { x: x * SCALE, y: TOP + y * SCALE, width: side, height: side };
      const after = meanOf(vertical, 1080, box);
      for (const channel of [0, 1, 2] as const) {
        const off = Math.abs(before[channel] - after[channel]);
        worst = Math.max(worst, off);
        sum += off;
        count += 1;
      }
    }
  }
  return { worst, mean: sum / count };
}

/**
 * The darkest and the whitest pixel in `box` of a picture `width` wide: of the three colours of
 * each the least, or what `level` takes of them.
 */
function whitenessOf(
  pixels: Buffer,
  width: number,
  box: Box,
  level: (...colours: number[]) => number = Math.min,
): { least: number; most: number } {
  let [least, most] = [255, 0];
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      const at = (y * width + x) * 4;
      const white = level(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!);
      least = Math.min(least, white);
      most = Math.max(most, white);
    }
  }
  return { least, most };
}

/** The map's background gets redder to the right, which is seen above and below the picture. */
function expectBackdrop(upright: Buffer, what: string): void {
  for (const box of BACKDROP) {
    const half = { ...box, width: box.width / 2 };
    const [left] = meanOf(upright, 1080, half);
    const [right] = meanOf(upright, 1080, { ...half, x: half.width });
    expect(left, `${what}: the background at ${box.y}`).toBeGreaterThan(10);
    expect(right - left, `${what}: the background at ${box.y}`).toBeGreaterThan(8);
    expect(whitenessOf(upright, 1080, box).most, `${what}: at ${box.y}`).toBeLessThan(150);
  }
}

/** The most two upright frames differ above and below the horizontal picture, of 255. */
function differenceOutside(a: Buffer, b: Buffer): number {
  let most = 0;
  const row = 1080 * 4;
  const [top, bottom] = [Math.floor(TOP), Math.ceil(1920 - TOP)];
  for (let at = 0; at < a.length; at++) {
    if (at === top * row) at = bottom * row;
    most = Math.max(most, Math.abs(a[at]! - b[at]!));
  }
  return most;
}

/** Moments in the play and in the results card, on the frame grid. */
function momentsOf(timeline: EditTimeline): number[] {
  const start = playStart(timeline);
  const results = cardClipsOf(timeline).find((card) => card.scene === 'results')!;
  return [start + 3000, start + 12_000, results.start + results.duration * 0.6].map(onFrameGrid);
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.click('[data-tab="layouts"]');
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** Saves the first of `LOOKS` with its pp counter large and half below the frame; gives the row's id. */
async function savedWithAnElementOverTheEdge(): Promise<string> {
  const { tracks } = structuredClone(
    BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === LOOKS[0])!.parts,
  );
  const pp = tracks.video
    .flatMap((track) => ('clips' in track ? track.clips : []))
    .find((clip) => clip.type === 'pp')!;
  pp.transform.rect = { x: 630, y: 984, width: 660, height: 192 };
  const { id } = await saveTracks('Over the edge', tracks);
  return `layoutPreset:${id}`;
}

describe('a horizontal layout preset in a vertical project', () => {
  it('shows the horizontal picture at 56% in the middle', async () => {
    const edge = await savedWithAnElementOverTheEdge();
    const looks = [...LOOKS, edge];
    const wide = new Map<string, Buffer[]>();
    const tall = new Map<string, Buffer[]>();
    for (const id of looks) {
      const moments = momentsOf(await applyRow(id));
      const frames: Buffer[] = [];
      for (const at of moments) frames.push(await previewPixels(page, at));
      for (const [n, frame] of frames.entries()) {
        const { least, most } = whitenessOf(frame, 1920, { x: 0, y: 0, width: 1920, height: 1080 });
        expect(most - least, `${id}, moment ${n}: something is drawn`).toBeGreaterThan(100);
      }
      wide.set(id, frames);
    }
    await reopenAs('vertical');
    for (const id of looks) {
      const timeline = await applyRow(id);
      const frames: Buffer[] = [];
      expect(timeline.shape).toBe('vertical');
      for (const [n, at] of momentsOf(timeline).entries()) {
        const upright = await previewPixels(page, at);
        frames.push(upright);
        expect(upright.length).toBe(1080 * 1920 * 4);
        // The results card is not made smaller: its group has a vertical one, which covers the frame.
        if (n < 2) expectBackdrop(upright, `${id} at ${at} ms`);
        // The texts are there during the play, which the first two moments are in.
        for (const box of n < 2 ? TEXTS : []) {
          const { most } = whitenessOf(upright, 1080, box);
          expect(most, `${id} at ${at} ms: the text at ${box.y}`).toBeGreaterThan(200);
        }
        await saveShot(
          page,
          `vertical-layouts-${id === edge ? 'edge' : id.replace('builtin:', '')}-${n}`,
        );
        if (n === 2) continue;
        const { worst, mean } = differenceOf(wide.get(id)![n]!, upright);
        expect(worst, `${id} at ${at} ms: the worst square`).toBeLessThan(SQUARE_TOLERANCE);
        expect(mean, `${id} at ${at} ms: all squares`).toBeLessThan(MEAN_TOLERANCE);
      }
      const results = cardClipsOf(timeline).find((card) => card.scene === 'results')!;
      expect(results.styleId, id).toBe('builtin:results.arc-vertical');
      tall.set(id, frames);
    }
    // What the horizontal frame cuts off an element is not drawn below the picture.
    for (const n of [0, 1]) {
      const outside = differenceOutside(tall.get(LOOKS[0])![n]!, tall.get(edge)![n]!);
      expect(outside, `moment ${n}: outside the picture`).toBeLessThanOrEqual(1);
    }
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('has every box at 0.5625, says so with an Undo, and leaves its file as it was', async () => {
    const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === LOOKS[0])!;
    const mine = await saveTracks('Wide look', preset.parts.tracks);
    await reopenAs('vertical');
    const before = (await savedProject(page)).project;
    const timeline = await applyRow(`layoutPreset:${mine.id}`);
    let boxes = 0;
    for (const track of preset.parts.tracks.video) {
      if (!('clips' in track)) continue;
      for (const clip of track.clips) {
        const box = clip.transform.rect;
        if (box === null) continue;
        const made = elementClipsOf(timeline).filter(
          (entry) => entry.type === clip.type && entry.styleId === clip.styleId,
        );
        // A style that fills its box keeps the box's size and is scaled; the others get a smaller box.
        const middles = made.map(({ transform }) => {
          const rect = transform.rect!;
          const size = [rect.width * transform.scale.value, rect.height * transform.scale.value];
          return [rect.x + rect.width / 2, rect.y + rect.height / 2, ...size].map(Math.round);
        });
        expect(middles).toContainEqual(
          [
            (box.x + box.width / 2) * SCALE,
            (box.y + box.height / 2) * SCALE + TOP,
            box.width * clip.transform.scale.value * SCALE,
            box.height * clip.transform.scale.value * SCALE,
          ].map(Math.round),
        );
        boxes += 1;
      }
    }
    expect(boxes).toBeGreaterThan(3);
    const toast = page.locator('.toast', { hasText: '“Wide look” applied, scaled down to 56%' });
    await toast.waitFor();
    expect(await page.locator('.studio-modified-badge').count()).toBe(0);
    await toast.locator('[data-toast-action="undo"]').click();
    const undone = await savedProjectWhen(
      page,
      (saved) => saved.project.layoutPresetId === before.layoutPresetId,
    );
    expect(undone.project.timeline).toEqual(before.timeline);
    const kept = await layoutPresetNamed(page, 'Wide look');
    expect(kept.layoutPreset).toEqual(mine.layoutPreset);
  }, 300_000);
});

describe.each(VERTICAL_LOOKS)('the vertical layout of %s', (look) => {
  it('draws its own playfield and every element round it, and none of the added texts', async () => {
    await reopenAs('vertical');
    const timeline = await applyRow(`builtin:${look}-vertical`);
    expect(elementClipsOf(timeline).filter(({ type }) => type === 'text')).toEqual([]);
    const styles = elementClipsOf(timeline).map(({ styleId }) => styleId);
    const withOwnAccuracy = look === 'riso';
    expect(styles.filter((id) => id.endsWith(`.${look}-vertical`))).toHaveLength(
      withOwnAccuracy ? 9 : 8,
    );
    const at = momentsOf(timeline)[1]!;
    const frame = await previewPixels(page, at);
    const { width, height } = REFERENCE_FRAMES.vertical;
    const pixel = (x: number, y: number): Rgba => {
      const offset = (y * width + x) * 4;
      return [frame[offset]!, frame[offset + 1]!, frame[offset + 2]!, frame[offset + 3]!];
    };
    await saveShotOf(() => makePng(width, height, pixel), `vertical-layouts-${look}-vertical`);
    for (const [name, box] of partsOf(look)) {
      // The most of the three: a plate may be in a full colour.
      const { least, most } = whitenessOf(frame, 1080, box, Math.max);
      expect(most - least, name).toBeGreaterThan(100);
    }
    expect(render.errors).toEqual([]);
  }, 300_000);
});

describe('the list of layout presets', () => {
  it('leaves the vertical ones out of a horizontal project and has them first in a vertical one', async () => {
    const wide = await layoutPresetNamed(page, 'Wide look');
    const layoutPreset = structuredClone(layoutPresetOfShape(wide.layoutPreset, 'vertical'));
    layoutPreset.manifest.name = 'Tall look';
    const tall = await invoke(page, 'layoutPresets.save', { id: null, layoutPreset });
    const tallRow = `[data-layout-preset="layoutPreset:${tall.id}"]`;

    await reopenAs('horizontal');
    await page.waitForSelector(`[data-layout-preset="layoutPreset:${wide.id}"]`);
    expect(await page.locator(tallRow).count()).toBe(0);
    expect(await page.textContent('[data-studio="vertical-layouts"]')).toBe(
      `${VERTICAL_LOOKS.length + 1} vertical layouts are in 9:16 projects`,
    );
    await saveShot(page, 'vertical-layouts-list-horizontal');

    await reopenAs('vertical');
    await page.waitForSelector(`[data-bin-body="layouts-vertical"] ${tallRow}`);
    const horizontal = page.locator('[data-bin-body="layouts-horizontal"]');
    const rows = await horizontal.locator('[data-layout-preset]').count();
    const wideLooks = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === undefined);
    expect(rows).toBe(wideLooks.length + 2);
    expect(await horizontal.getByText('Shrinks to 56%').count()).toBe(rows);
    // The name of a row and the line about its size are one under the other, however narrow the tab.
    const covered = await horizontal.locator('.studio-layout-preset__text').evaluateAll(
      (texts) =>
        texts.filter((text) => {
          const lines = [...text.children].map((line) => line.getBoundingClientRect());
          return lines.some((line, i) => i > 0 && line.top < lines[i - 1]!.bottom);
        }).length,
    );
    expect(covered).toBe(0);
    expect(await page.locator('[data-studio="vertical-layouts"]').count()).toBe(0);
    await saveShot(page, 'vertical-layouts-list-vertical');
  }, 300_000);
});

describe('a look folder in a vertical project', () => {
  const ROW = '[data-studio="style-folder"]';
  const DIALOG = 'dialog[data-dialog="new-look-folder"]';
  interface Layout {
    shape?: string;
    theme: { accent: string };
    elements: Record<string, { box?: Box }>;
  }
  const layoutIn = async (folder: string): Promise<Layout> =>
    JSON.parse(await readFile(path.join(folder, 'layout.json'), 'utf8'));
  const versionShown = (text: string): Promise<unknown> =>
    page.locator(`${ROW} [data-studio="folder-version"]`, { hasText: text }).waitFor();

  /** Where the element of `type` is in the middle of the upright frame for `box` of the horizontal one. */
  const middleOf = (box: Box): number[] =>
    [(box.x + box.width / 2) * SCALE, (box.y + box.height / 2) * SCALE + TOP].map(Math.round);
  async function untilAt(type: string, box: Box, accent: string): Promise<void> {
    const { project } = await savedProjectWhen(page, (saved) =>
      elementClipsOf(saved.project.timeline).some(
        (clip) => clip.type === type && clip.theme.accent === accent,
      ),
    );
    const clip = elementClipsOf(project.timeline).find((entry) => entry.type === type)!;
    const rect = clip.transform.rect!;
    const middle = [rect.x + rect.width / 2, rect.y + rect.height / 2].map(Math.round);
    expect(middle, `${type} with ${accent}`).toEqual(middleOf(box));
    expect(rect.width * clip.transform.scale.value).toBeCloseTo(box.width * SCALE, 6);
  }

  it('is made smaller when it is opened, and stays so while its files are saved', async () => {
    const folder = path.join(launched.tempDir, 'wide-look');
    const made = newFolder('arc');
    if ('error' in made) throw new Error(made.error);
    for (const [name, text] of made.files) {
      const file = path.join(folder, ...name.split('/'));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    await reopenAs('vertical');
    await answerImportDialog(launched.app, [folder]);
    await page.click('[data-studio="open-style-folder"]');
    await page.locator('.toast', { hasText: '“wide-look” applied, scaled down to 56%' }).waitFor();
    await versionShown('Version 1 of 1');
    const layout = await layoutIn(folder);
    const combo = layout.elements.combo!.box!;
    await untilAt('combo', combo, layout.theme.accent);

    const save = (change: Layout): Promise<void> =>
      writeFile(path.join(folder, 'layout.json'), JSON.stringify(change, null, 2));
    const orange: Layout = { ...layout, theme: { ...layout.theme, accent: '#ff8a3d' } };
    await save(orange);
    await versionShown('Version 2 of 2');
    await untilAt('combo', combo, '#ff8a3d');
    const box = { ...combo, x: combo.x + 100 };
    await save({
      ...orange,
      theme: { ...layout.theme, accent: '#3dff8a' },
      elements: { ...layout.elements, combo: { ...layout.elements.combo, box } },
    });
    await versionShown('Version 3 of 3');
    await untilAt('combo', box, '#3dff8a');
    await untilAt('pp', layout.elements.pp!.box!, '#3dff8a');
    expect(await page.locator('[data-studio="folder-modified"]').count()).toBe(0);
    await saveShot(page, 'vertical-look-folder');

    // In another shape: nothing of it is taken, until the folder is opened again.
    const before = (await savedProject(page)).project.timeline;
    const place = { x: 420, y: 1500, width: 240, height: 56 };
    const combos = { ...layout.elements, combo: { ...layout.elements.combo, box: place } };
    await save({ ...orange, shape: 'vertical', elements: combos });
    await versionShown('Version 4 of 4');
    await page.waitForSelector(`${ROW} [data-studio="folder-reshaped"]`);
    expect((await savedProject(page)).project.timeline).toEqual(before);
    await saveShot(page, 'vertical-look-folder-reshaped');
    expect(await page.locator(`${ROW} [data-studio="folder-apply"]`).count()).toBe(0);
    await page.click(`${ROW} [data-studio="folder-open-again"]`);
    const { project } = await savedProjectWhen(page, (saved) =>
      saved.project.timeline.video.every(({ id }) => id !== 'vertical-backdrop'),
    );
    const now = elementClipsOf(project.timeline).find(({ type }) => type === 'combo')!;
    expect(now.transform.rect).toEqual(place);
    await page.waitForSelector(`${ROW} [data-studio="folder-reshaped"]`, { state: 'detached' });
  }, 300_000);

  it('is a vertical one when it is made from the project as it looks now', async () => {
    const folder = path.join(launched.tempDir, 'tall-look');
    await answerSaveDialog(launched.app, folder);
    await page.click('[data-studio="new-style-folder"]');
    await page.waitForSelector(`${DIALOG}[open]`);
    await page.click(`${DIALOG} [data-select="look-start"] .select__btn`);
    await page.click(`${DIALOG} [data-select="look-start"] [role="option"][data-value="now"]`);
    await page.waitForSelector(`${DIALOG} [data-action="create"]:not([disabled])`);
    await page.click(`${DIALOG} [data-action="create"]`);
    await page.waitForSelector(DIALOG, { state: 'detached' });
    expect((await layoutIn(folder)).shape).toBe('vertical');
    const row = page.locator(`${ROW}[aria-label="tall-look"]`);
    await row.waitFor();
    expect(await row.locator('[data-studio="folder-modified"]').count()).toBe(0);

    await reopenAs('horizontal');
    await answerImportDialog(launched.app, [folder]);
    await page.click('[data-studio="open-style-folder"]');
    await page.locator('.toast', { hasText: 'is for vertical (9:16) videos' }).waitFor();
  }, 300_000);
});

describe('a style made for vertical videos', () => {
  const PACK_ID = 'example:combo.tall';
  const pack = (formatVersion: number): Manifest => ({
    format: 'osu-replay-director/style',
    formatVersion,
    orientation: 'vertical',
    id: PACK_ID,
    type: 'combo',
    name: 'Tall',
    version: '1.0.0',
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 400, height: 200, resize: 'scale' },
    place: { x: 340, y: 1500 },
    root: [{ type: 'rect', id: 'back', x: 0, y: 0, width: 400, height: 200, fill: '#ff00ff' }],
  });

  async function importPack(formatVersion: number): Promise<void> {
    const file = path.join(launched.tempDir, `tall-${formatVersion}.ordstyle`);
    await writeFile(file, stylePackZip(pack(formatVersion)));
    await answerImportDialog(launched.app, [file]);
    await chooseStyleMenuItem(page, 'import-style-pack');
  }

  const selectCombo = async (): Promise<void> => {
    const { timeline } = (await savedProject(page)).project;
    await selectClip(page, elementClipsOf(timeline).find((clip) => clip.type === 'combo')!.id);
  };

  /** The headings of the two shapes in the picker, in order. */
  const headings = (): Promise<string[]> =>
    page
      .locator('[data-studio="styles-vertical"], [data-studio="styles-horizontal"]')
      .allTextContents();

  it('needs version 5 of the format, and is offered to both shapes, its own first', async () => {
    await reopenAs('horizontal');
    await selectCombo();
    await setStylesOpen(page, true);
    expect(await page.locator(`[data-style="${PACK_ID}"]`).count()).toBe(0);
    await importPack(4);
    await page.waitForSelector('dialog[data-dialog="style-pack-refused"][open]');
    expect(await page.locator('[data-field="pack-errors"] li').allTextContents()).toEqual([
      'orientation: needs formatVersion 5 or later (this pack says 4)',
    ]);
    await page.click('dialog[data-dialog="style-pack-refused"] [data-action="cancel"]');
    await importPack(5);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    expect(await headings()).toEqual(['Horizontal', 'Vertical']);

    await reopenAs('vertical');
    await selectCombo();
    await page.waitForSelector(`[data-style="${PACK_ID}"]`);
    expect(await headings()).toEqual(['Vertical', 'Horizontal']);
    await saveShot(page, 'vertical-styles-picker');
  }, 300_000);
});

describe('the first 9:16 of a project in a look', () => {
  const START = '.menu.is-open [data-item="vertical-start"]';

  it('offers that look made for vertical videos or the picture smaller, and makes it', async () => {
    await reopenAs('horizontal');
    await applyRow('builtin:block');
    // The tests before applied vertical layout presets, which made the last of them the choice.
    await openSettings(page, 'playback');
    await chooseStart(page, 'default', VERTICAL_START_ROW);
    await closeSettings(page);
    await page.click('[data-studio="shape"] [data-shape="vertical"]');
    await page.waitForSelector(START);
    expect(await page.locator(START).allTextContents()).toEqual([
      'Block Vertical',
      'Shrink this layout',
    ]);
    await saveShot(page, 'vertical-layouts-start-block');
    await page.locator(START).first().click();
    const { project } = await savedProjectWhen(
      page,
      (saved) => saved.project.timeline.shape === 'vertical',
    );
    const styles = elementClipsOf(project.timeline).map(({ styleId }) => styleId);
    expect(styles.filter((id) => id.endsWith('.block-vertical'))).toHaveLength(8);
  }, 300_000);
});
