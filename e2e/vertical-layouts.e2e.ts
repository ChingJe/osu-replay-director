// End-to-end check of layout presets and styles for the two shapes of video, on a synthetic map
// played by Auto. A horizontal layout preset applied to a vertical project is made smaller and put
// in the middle: its boxes, its toast with Undo, and the picture itself, which has to be the
// horizontal video's at 56%. A horizontal project lists no vertical layout preset and says how many
// there are. A style that says it is for vertical videos needs version 5 of the format, and comes
// first in a vertical project and last in a horizontal one. Nothing in the interface makes a
// vertical project yet, so its file is written by hand.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_LAYOUT_PRESETS,
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  layoutPresetOfShape,
} from '@ord/core';
import type { FrameShape } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';
import { answerImportDialog, invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { layoutPresetNamed, savedProject, savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import { selectClip } from './studio-elements.ts';
import { chooseStyleMenuItem } from './style-menu.ts';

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

/** Applies the layout preset of the row `id`, and gives the time line it made. */
async function applyRow(id: string): Promise<EditTimeline> {
  await page.click(`[data-layout-preset="${id}"]`);
  await page.waitForSelector(`[data-layout-preset="${id}"][aria-pressed="true"]`);
  const { project } = await savedProjectWhen(page, (saved) => saved.project.layoutPresetId === id);
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  return project.timeline;
}

/** The mean colour of the part of an RGBA picture `width` wide, its edges counted by how much of a pixel is in it. */
function meanOf(
  pixels: Buffer,
  width: number,
  box: { x: number; y: number; width: number; height: number },
): [number, number, number] {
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

describe('a horizontal layout preset in a vertical project', () => {
  it('shows the horizontal picture at 56% in the middle', async () => {
    const wide = new Map<string, Buffer[]>();
    for (const id of LOOKS) {
      const moments = momentsOf(await applyRow(id));
      const frames: Buffer[] = [];
      for (const at of moments) frames.push(await previewPixels(page, at));
      wide.set(id, frames);
    }
    await reopenAs('vertical');
    for (const id of LOOKS) {
      const timeline = await applyRow(id);
      expect(timeline.shape).toBe('vertical');
      for (const [n, at] of momentsOf(timeline).entries()) {
        const upright = await previewPixels(page, at);
        expect(upright.length).toBe(1080 * 1920 * 4);
        await saveShot(page, `vertical-layouts-${id.replace('builtin:', '')}-${n}`);
        const { worst, mean } = differenceOf(wide.get(id)![n]!, upright);
        expect(worst, `${id} at ${at} ms: the worst square`).toBeLessThan(SQUARE_TOLERANCE);
        expect(mean, `${id} at ${at} ms: all squares`).toBeLessThan(MEAN_TOLERANCE);
      }
    }
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('has every box at 0.5625, says so with an Undo, and leaves its file as it was', async () => {
    const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === LOOKS[0])!;
    const mine = await invoke(page, 'layoutPresets.save', {
      id: null,
      layoutPreset: {
        format: LAYOUT_PRESET_FORMAT,
        version: LAYOUT_PRESET_FORMAT_VERSION,
        manifest: {
          name: 'Wide look',
          author: '',
          createdAt: '2026-01-01T00:00:00.000Z',
          appVersion: '0.3.0',
          description: null,
          baseLayoutPreset: null,
        },
        parts: { tracks: preset.parts.tracks },
        assets: [],
        stylePacks: [],
      },
    });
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
      '1 vertical layout is in 9:16 projects',
    );
    await saveShot(page, 'vertical-layouts-list-horizontal');

    await reopenAs('vertical');
    await page.waitForSelector(`[data-bin-body="layouts-vertical"] ${tallRow}`);
    const horizontal = page.locator('[data-bin-body="layouts-horizontal"]');
    const rows = await horizontal.locator('[data-layout-preset]').count();
    expect(rows).toBe(BUILTIN_LAYOUT_PRESETS.length + 1);
    expect(await horizontal.getByText('Shrinks to 56%').count()).toBe(rows);
    expect(await page.locator('[data-studio="vertical-layouts"]').count()).toBe(0);
    await saveShot(page, 'vertical-layouts-list-vertical');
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
    expect(await headings()).toEqual([]);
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
