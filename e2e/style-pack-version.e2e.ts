// End-to-end check of the format version of a style pack, on a synthetic map played by Auto. A
// pack that writes what version 3 added (`overflow` and `textEdge` of a text, the `slant` of its
// plate) and says version 2 is refused in the dialog with the line that names the version it
// needs, and nothing is installed. The same pack saying version 3 is installed from its file, used
// by the selected combo element and drawn: the text that is too wide ends with an ellipsis within
// its room (the same text without the ellipsis runs on past it), and the plate is a parallelogram.
// What is drawn is read back from the preview's pixels.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { onFrameGrid, playStart, previewPixels } from './preview-rig.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import {
  openAutoStudio,
  savedElementClip,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';
import { chooseStyleMenuItem } from './style-menu.ts';

let launched: LaunchedApp;
let page: Page;
let comboId: string;

const PACK_ID = 'example:combo.labels';
/** The room the two long texts have (their `maxWidth`); the yellow bar above them is as wide. */
const ROOM = 240;
const LONG = 'H'.repeat(16);
/** The plate of the label: 80 high, leaning by 40. */
const PLATE = { height: 80, slant: 40 };
/** The pack's own size, and where it places an element. */
const BOX = { width: 600, height: 320 };
const PLACE = { x: 200, y: 200 };

/**
 * A pack of a combo element that uses the three properties of version 3, in colours nothing else
 * on the frame has: a yellow bar as wide as the room of the texts, the long text cut with an
 * ellipsis in green, the same text left as it is in blue, and a label on a slanted plate in
 * magenta, placed by its capitals.
 */
function labelsPack(formatVersion: number): Manifest {
  const long = { text: LONG, font: 'inter', weight: 700, size: 48, maxWidth: ROOM, minShrink: 1 };
  return {
    format: 'osu-replay-director/style',
    formatVersion,
    id: PACK_ID,
    type: 'combo',
    name: 'Labels',
    version: '1.0.0',
    author: 'example',
    license: 'CC0-1.0',
    box: { ...BOX, resize: 'scale' },
    place: PLACE,
    root: [
      { type: 'rect', id: 'back', x: 0, y: 0, ...BOX, fill: '#101010' },
      { type: 'rect', id: 'room', x: 20, y: 16, width: ROOM, height: 12, fill: '#ffff00' },
      { type: 'text', id: 'cut', x: 20, y: 40, colour: '#00ff00', ...long, overflow: 'ellipsis' },
      { type: 'text', id: 'kept', x: 20, y: 110, colour: '#0000ff', ...long, overflow: 'clip' },
      {
        type: 'text',
        id: 'label',
        x: 80,
        y: 240,
        text: 'AB',
        font: 'inter',
        weight: 700,
        size: 40,
        colour: '#ff00ff',
        valign: 'middle',
        textEdge: 'cap',
        plate: { fill: '#ff00ff', padding: [PLATE.slant, 0], ...PLATE },
      },
    ],
  };
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  comboId = (await savedElementClips(page)).find((clip) => clip.type === 'combo')!.id;
  await selectClip(page, comboId);
});

afterAll(async () => {
  await launched?.close();
});

/** Opens the pack of `formatVersion` through the "+" next to Style (the test answers the open dialog). */
async function importPack(
  name: string,
  formatVersion: number,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const file = path.join(launched.tempDir, `${name}.ordstyle`);
  await writeFile(file, stylePackZip({ ...labelsPack(formatVersion), ...extra }));
  await answerImportDialog(launched.app, [file]);
  await chooseStyleMenuItem(page, 'import-style-pack');
}

/** Where the pixels of one colour are on a frame: their box, edges included. */
interface Extent {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

type Match = (r: number, g: number, b: number) => boolean;
// A pure colour of the pack, fully covered: an edge that is smoothed is not counted.
const HIGH = 230;
const LOW = 40;
const YELLOW: Match = (r, g, b) => r > HIGH && g > HIGH && b < LOW;
const GREEN: Match = (r, g, b) => r < LOW && g > HIGH && b < LOW;
const BLUE: Match = (r, g, b) => r < LOW && g < LOW && b > HIGH;
const MAGENTA: Match = (r, g, b) => r > HIGH && g < LOW && b > HIGH;

const WIDTH = 1920;
const HEIGHT = 1080;

/** A part of the frame, edges included. */
interface Region {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** The box of the pixels `match` accepts in `region` of `frame`; null when there are none. */
function extentOf(frame: Buffer, match: Match, region: Region): Extent | null {
  let found: { left: number; right: number; top: number; bottom: number } | null = null;
  for (let y = region.top; y <= region.bottom; y++) {
    for (let x = region.left; x <= region.right; x++) {
      const at = (y * WIDTH + x) * 4;
      if (!match(frame[at]!, frame[at + 1]!, frame[at + 2]!)) continue;
      found =
        found === null
          ? { left: x, right: x, top: y, bottom: y }
          : {
              left: Math.min(found.left, x),
              right: Math.max(found.right, x),
              top: Math.min(found.top, y),
              bottom: Math.max(found.bottom, y),
            };
    }
  }
  return found === null
    ? null
    : { ...found, width: found.right - found.left + 1, height: found.bottom - found.top + 1 };
}

/**
 * Where the element `id` in the style of the pack is drawn on the frame: its own box (the one the
 * pack places it in while the clip has none), scaled about its middle and moved as its clip says.
 * Only this part of the frame is read, so that nothing else the play draws (a cursor, a
 * judgement) is taken for a colour of the pack.
 */
async function regionOf(id: string): Promise<Region> {
  const { rect, scale, position } = (await savedElementClip(page, id)).transform;
  const box = rect ?? { ...PLACE, ...BOX };
  const width = box.width * scale.value;
  const height = box.height * scale.value;
  const left = box.x + box.width / 2 + position.value[0] - width / 2;
  const top = box.y + box.height / 2 + position.value[1] - height / 2;
  return {
    left: Math.max(0, Math.floor(left)),
    right: Math.min(WIDTH - 1, Math.ceil(left + width)),
    top: Math.max(0, Math.floor(top)),
    bottom: Math.min(HEIGHT - 1, Math.ceil(top + height)),
  };
}

/** The highest row with a pixel `match` accepts in the last `columns` columns of `box`; null when there is none. */
function topOfTail(frame: Buffer, match: Match, box: Extent, columns: number): number | null {
  for (let y = box.top; y <= box.bottom; y++) {
    for (let x = box.right - columns + 1; x <= box.right; x++) {
      const at = (y * WIDTH + x) * 4;
      if (match(frame[at]!, frame[at + 1]!, frame[at + 2]!)) return y;
    }
  }
  return null;
}

describe('a pack that uses what format version 3 added', () => {
  it('is refused when it says version 2: the dialog names the version each property needs, and nothing is installed', async () => {
    await importPack('labels-v2', 2);
    await page.waitForSelector('dialog[data-dialog="style-pack-refused"][open]');
    const lines = await page.locator('[data-field="pack-errors"] li').allTextContents();
    expect(lines).toEqual([
      'root[2].overflow: needs formatVersion 3 or later (this pack says 2)',
      'root[3].overflow: needs formatVersion 3 or later (this pack says 2)',
      'root[4].textEdge: needs formatVersion 3 or later (this pack says 2)',
      'root[4].plate.slant: needs formatVersion 3 or later (this pack says 2)',
    ]);
    await saveShot(page, 'style-pack-version-refused');
    await page.click('dialog[data-dialog="style-pack-refused"] [data-action="cancel"]');
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    expect(await page.locator('[data-studio="pack-styles"]').count()).toBe(0);
    expect((await savedElementClip(page, comboId)).styleId).not.toBe(PACK_ID);
  });

  it('is refused with the line that asks for an update alone when it says a version later than the program’s', async () => {
    // A later format may have added properties this program has not heard of; none is listed.
    await importPack('labels-later', 99, { motion: { speed: 2 } });
    await page.waitForSelector('dialog[data-dialog="style-pack-refused"][open]');
    const lines = await page.locator('[data-field="pack-errors"] li').allTextContents();
    expect(lines).toEqual([
      'formatVersion: This style pack needs a newer version of osu-replay-director',
    ]);
    await page.click('dialog[data-dialog="style-pack-refused"] [data-action="cancel"]');
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
  });

  it('is installed when it says version 3, and draws the cut text and the slanted plate', async () => {
    await importPack('labels-v3', 3);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    const packs = await invoke(page, 'stylePacks.list', {});
    expect(packs.map((pack) => [pack.manifest.id, pack.manifest.formatVersion])).toEqual([
      [PACK_ID, 3],
    ]);
    expect((await savedElementClip(page, comboId)).styleId).toBe(PACK_ID);

    const { timeline } = (await savedProject(page)).project;
    const frame = await previewPixels(page, onFrameGrid(playStart(timeline) + 1000));
    await saveShot(page, 'style-pack-version-drawn');

    // The room of the texts as drawn (the element's box scales the pack).
    const region = await regionOf(comboId);
    const room = extentOf(frame, YELLOW, region)!;
    expect(room).not.toBeNull();
    const scale = room.width / ROOM;
    expect(scale).toBeGreaterThan(0.25);

    // The text with the ellipsis starts where its room does and ends within it; the same text
    // without it runs on, more than twice as wide as the room (16 capitals of 48 px).
    const cut = extentOf(frame, GREEN, region)!;
    const kept = extentOf(frame, BLUE, region)!;
    expect(cut).not.toBeNull();
    expect(kept).not.toBeNull();
    // Whole pixels: the first stem starts a little inside the box of its letter, and a smoothed
    // edge is not counted.
    expect(Math.abs(cut.left - kept.left)).toBeLessThanOrEqual(1);
    expect(cut.right).toBeLessThanOrEqual(room.right + 1);
    expect(cut.width).toBeGreaterThan(room.width * 0.6);
    expect(kept.width).toBeGreaterThan(room.width * 2);

    // It ends with the dots of the ellipsis: the end of the cut text has ink only near the
    // baseline, where the end of the other text is the stem of a capital, as high as the text.
    const tail = Math.max(2, Math.round(cut.height * 0.4));
    const dots = topOfTail(frame, GREEN, cut, tail)!;
    const stem = topOfTail(frame, BLUE, kept, tail)!;
    expect(dots).not.toBeNull();
    expect(dots).toBeGreaterThan(cut.top + cut.height * 0.6);
    expect(stem).toBeLessThan(kept.top + kept.height * 0.2);

    // The plate is a parallelogram: its top edge is the bottom edge moved right by the slant, the
    // two as long as each other. The rows looked at are a little inside, clear of the smoothed
    // edges at the top and bottom.
    const plate = extentOf(frame, MAGENTA, region)!;
    expect(plate).not.toBeNull();
    expect(plate.height).toBeGreaterThan(PLATE.height * scale * 0.9);
    const inset = Math.max(2, Math.round(plate.height * 0.1));
    const row = (y: number): Extent => extentOf(frame, MAGENTA, { ...region, top: y, bottom: y })!;
    const upper = row(plate.top + inset);
    const lower = row(plate.bottom - inset);
    // Between the two rows the edge moves by the slant times the share of the height between them.
    const lean = (PLATE.slant * scale * (plate.height - 2 * inset)) / plate.height;
    expect(lean).toBeGreaterThan(8);
    // 2 px: each end of a row is a whole pixel of an edge that crosses it at a slope.
    expect(Math.abs(upper.left - lower.left - lean)).toBeLessThanOrEqual(2);
    expect(Math.abs(upper.right - lower.right - lean)).toBeLessThanOrEqual(2);
    expect(Math.abs(upper.width - lower.width)).toBeLessThanOrEqual(2);
  });
});
