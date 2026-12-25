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

/** How many elements of a layout have a vertical style of its look, where more than 8 do. */
const OWN_STYLES: Readonly<Record<string, number>> = {
  arc: 9,
  hairline: 11,
  arcade: 9,
  riso: 9,
  visor: 11,
};

describe.each(VERTICAL_LOOKS)('the vertical layout of %s', (look) => {
  it('draws its own playfield and every element round it, and none of the added texts', async () => {
    await reopenAs('vertical');
    const timeline = await applyRow(`builtin:${look}-vertical`);
    expect(elementClipsOf(timeline).filter(({ type }) => type === 'text')).toEqual([]);
    const styles = elementClipsOf(timeline).map(({ styleId }) => styleId);
    expect(styles.filter((id) => id.endsWith(`.${look}-vertical`))).toHaveLength(
      OWN_STYLES[look] ?? 8,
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

const videoOf = (shape: FrameShape) =>
  BUILTIN_LAYOUT_PRESETS.filter((preset) => (preset.shape ?? 'horizontal') === shape);

/** The tracks of the first built-in horizontal layout preset, saved as one of the user's. */
const saveWideLook = (): Promise<StoredLayoutPreset> =>
  saveTracks('Wide look', videoOf('horizontal')[0]!.parts.tracks);

describe('the list of layout presets', () => {
  const OWN = '[data-bin-body="layouts-mine"] [data-layout-preset]';
  const rowsOf = (selector: string): Promise<(string | null)[]> =>
    page
      .locator(selector)
      .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-layout-preset')));

  it('has those of the shape of the project alone, and says nothing of the others', async () => {
    const wide = await saveWideLook();
    const layoutPreset = structuredClone(layoutPresetOfShape(wide.layoutPreset, 'vertical'));
    layoutPreset.manifest.name = 'Tall look';
    const tall = await invoke(page, 'layoutPresets.save', { id: null, layoutPreset });

    for (const [shape, own] of [
      ['horizontal', wide],
      ['vertical', tall],
    ] as const) {
      await reopenAs(shape);
      await page.waitForSelector(`[data-layout-preset="layoutPreset:${own.id}"]`);
      expect(await rowsOf(OWN)).toEqual([`layoutPreset:${own.id}`]);
      expect(await rowsOf('[data-bin-body="layouts-builtin"] [data-layout-preset]')).toEqual(
        videoOf(shape).map(({ id }) => id),
      );
      const other = shape === 'horizontal' ? '9:16' : '16:9';
      expect(await page.textContent('[data-bin-body="layouts-mine"]')).not.toContain(other);
      await saveShot(page, `vertical-layouts-list-${shape}`);
    }
  }, 300_000);

  it('keeps an imported one of the other shape without applying it, and says where it is', async () => {
    const wide = await layoutPresetNamed(page, 'Wide look');
    const file = path.join(launched.tempDir, 'Wide look.ordlayout');
    await reopenAs('horizontal');
    await answerSaveDialog(launched.app, file);
    await page.click(`[data-layout-preset-menu="${wide.id}"]`);
    await page.click('[data-item="export"]');
    await page.click('dialog[data-dialog="layout-preset-export"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-export"]', { state: 'detached' });
    await invoke(page, 'layoutPresets.delete', { id: wide.id });

    await reopenAs('vertical');
    const before = (await savedProject(page)).project.timeline;
    await answerImportDialog(launched.app, [file]);
    await page.click('[data-studio="import-layout-preset"]');
    const dialog = 'dialog[data-dialog="layout-preset-import"]';
    await page.waitForSelector(`${dialog}[open]`);
    expect(await page.textContent(`${dialog} [data-field="import-misfit"]`)).toBe(
      'This layout preset is for horizontal (16:9) videos, and this project is vertical.',
    );
    expect(await page.isDisabled(`${dialog} [data-field="import-apply"]`)).toBe(true);
    await page.click(`${dialog} [data-action="confirm"]`);
    await page.locator('.toast', { hasText: 'it is listed in 16:9 projects' }).waitFor();
    expect((await savedProject(page)).project.timeline).toEqual(before);
    const kept = await layoutPresetNamed(page, 'Wide look');
    expect(await page.locator(`[data-layout-preset="layoutPreset:${kept.id}"]`).count()).toBe(0);
  }, 300_000);
});

describe('a look folder', () => {
  const ROW = '[data-studio="style-folder"]';
  const DIALOG = 'dialog[data-dialog="new-look-folder"]';

  async function openFolder(folder: string): Promise<void> {
    await answerImportDialog(launched.app, [folder]);
    await page.click('[data-studio="open-style-folder"]');
  }

  it('of a horizontal look is not put in a vertical project', async () => {
    const folder = path.join(launched.tempDir, 'wide-look');
    const made = newFolder('arc');
    if ('error' in made) throw new Error(made.error);
    for (const [name, text] of made.files) {
      const file = path.join(folder, ...name.split('/'));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    await reopenAs('vertical');
    const before = (await savedProject(page)).project.timeline;
    await openFolder(folder);
    await page.locator('.toast', { hasText: 'is for horizontal (16:9) videos' }).waitFor();
    expect((await savedProject(page)).project.timeline).toEqual(before);
  }, 300_000);

  it('is a vertical one when it is made from a vertical project as it looks now', async () => {
    const folder = path.join(launched.tempDir, 'tall-look');
    await reopenAs('vertical');
    await answerSaveDialog(launched.app, folder);
    await page.click('[data-studio="new-style-folder"]');
    await page.waitForSelector(`${DIALOG}[open]`);
    await page.click(`${DIALOG} [data-select="look-start"] .select__btn`);
    await page.click(`${DIALOG} [data-select="look-start"] [role="option"][data-value="now"]`);
    await page.waitForSelector(`${DIALOG} [data-action="create"]:not([disabled])`);
    await page.click(`${DIALOG} [data-action="create"]`);
    await page.waitForSelector(DIALOG, { state: 'detached' });
    const layout = JSON.parse(await readFile(path.join(folder, 'layout.json'), 'utf8')) as {
      shape?: string;
    };
    expect(layout.shape).toBe('vertical');
    const row = page.locator(`${ROW}[aria-label="tall-look"]`);
    await row.waitFor();
    expect(await row.locator('[data-studio="folder-modified"]').count()).toBe(0);
    await saveShot(page, 'vertical-look-folder');

    await reopenAs('horizontal');
    await openFolder(folder);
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

  const inUse = (styleId: string): string => `[data-style="${styleId}"][aria-pressed="true"]`;
  const comboStyle = async (): Promise<string> =>
    elementClipsOf((await savedProject(page)).project.timeline).find(
      (clip) => clip.type === 'combo',
    )!.styleId;

  async function pickerOfCombo(): Promise<void> {
    await selectCombo();
    await setStylesOpen(page, true);
  }

  it('needs version 5 of the format, and is offered to vertical videos alone', async () => {
    await reopenAs('horizontal');
    await applyRow('builtin:showcase');
    await pickerOfCombo();
    await importPack(4);
    await page.waitForSelector('dialog[data-dialog="style-pack-refused"][open]');
    expect(await page.locator('[data-field="pack-errors"] li').allTextContents()).toEqual([
      'orientation: needs formatVersion 5 or later (this pack says 4)',
    ]);
    await page.click('dialog[data-dialog="style-pack-refused"] [data-action="cancel"]');
    await importPack(5);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page
      .locator('.toast', { hasText: 'Installed Tall. It is a style for vertical (9:16) videos.' })
      .waitFor();
    expect(await page.locator(`[data-style="${PACK_ID}"]`).count()).toBe(0);

    await reopenAs('vertical');
    await applyRow('builtin:arc-vertical');
    await pickerOfCombo();
    await page.waitForSelector(`[data-style="${PACK_ID}"]`);
    expect(await page.locator('[data-style="builtin:combo.showcase"]').count()).toBe(0);
    await saveShot(page, 'vertical-styles-picker');
  }, 300_000);

  it('keeps showing the style in use when the project is of the other shape', async () => {
    await reopenAs('horizontal');
    await pickerOfCombo();
    const tall = await comboStyle();
    expect(tall).toBe('builtin:combo.arc-vertical');
    await page.waitForSelector(inUse(tall));

    await applyRow('builtin:showcase');
    await reopenAs('vertical');
    await pickerOfCombo();
    await page.waitForSelector(inUse(await comboStyle()));
  }, 300_000);

  // The top of a beatmap card is clear, for the play under it.
  const thirdsDrawn: Partial<Record<string, readonly number[]>> = {
    beatmapCard: [1, 2],
    results: [0, 1, 2],
  };
  /**
   * What is wrong with the picture of each tile, '' for nothing: a third of its height that should
   * be drawn and has no detail, or detail on its left or right edge, where a cut card would be.
   */
  const tileFaults = (found: Element[], thirds: readonly number[]): string[] =>
    found.map((tile) => {
      const canvas = tile.querySelector('canvas')!;
      const { width, height } = canvas;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
      const stepsIn = (left: number, right: number, top: number, bottom: number) => {
        let steps = 0;
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            const at = (y * width + x) * 4;
            if ([0, 1, 2, 3].some((i) => Math.abs(data[at + i]! - data[at + 4 + i]!) > 24)) steps++;
          }
        }
        return steps;
      };
      const faults = thirds
        .filter((third) => {
          const top = Math.floor((third * height) / 3);
          return stepsIn(0, width - 1, top, Math.floor(((third + 1) * height) / 3)) < 20;
        })
        .map((third) => `nothing in third ${third + 1}`);
      if (stepsIn(0, 2, 0, height) + stepsIn(width - 3, width - 1, 0, height) > 0) {
        faults.push('cut at a side');
      }
      return faults.join(', ');
    });

  it('has tiles of vertical cards that show the whole card', async () => {
    await reopenAs('vertical');
    await applyRow('builtin:arc-vertical');
    // The player card has no vertical style.
    const cards = cardClipsOf((await savedProject(page)).project.timeline).filter(
      (card) => card.scene !== 'playerCard',
    );
    expect(cards.map((card) => card.scene).sort()).toEqual(['beatmapCard', 'results']);
    for (const card of cards) {
      await selectClip(page, card.id);
      await setStylesOpen(page, true);
      const tiles = page.locator('[data-style$="-vertical"] .studio-scene-thumb');
      await tiles.first().waitFor();
      // A tile that was just replaced measures 0 by 0.
      const ratios = () =>
        tiles.evaluateAll((found) =>
          found.map((tile) =>
            [tile, tile.querySelector('canvas')].map((part) => {
              const { width, height } = part?.getBoundingClientRect() ?? { width: 0, height: 0 };
              return (width / height).toFixed(1);
            }),
          ),
        );
      const upright = (9 / 16).toFixed(1);
      await expect
        .poll(ratios, { timeout: 30_000, interval: 250 })
        .toEqual(Array.from({ length: await tiles.count() }, () => [upright, upright]));
      await expect
        .poll(() => tiles.evaluateAll(tileFaults, thirdsDrawn[card.scene]!), {
          timeout: 30_000,
          interval: 250,
        })
        .toEqual(Array(await tiles.count()).fill(''));
      await saveShot(page, `vertical-card-tiles-${card.scene}`);
    }
  }, 300_000);
});

describe('the first 9:16 of a project in a look', () => {
  it('makes that look’s vertical version at once', async () => {
    await reopenAs('horizontal');
    await applyRow('builtin:block');
    // The tests before applied vertical layout presets, which made the last of them the choice.
    await openSettings(page, 'playback');
    await chooseStart(page, 'default', VERTICAL_START_ROW);
    await closeSettings(page);
    await page.click('[data-studio="shape"] [data-shape="vertical"]');
    await page.waitForSelector('.toast:has-text("from “Block Vertical”.")');
    const { project } = await savedProjectWhen(
      page,
      (saved) => saved.project.timeline.shape === 'vertical',
    );
    const styles = elementClipsOf(project.timeline).map(({ styleId }) => styleId);
    expect(styles.filter((id) => id.endsWith('.block-vertical'))).toHaveLength(8);
  }, 300_000);
});
