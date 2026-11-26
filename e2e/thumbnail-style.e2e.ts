// End-to-end check of the thumbnail's style, on a synthetic map played by Auto: a made-up pack of a
// thumbnail is imported from the "+" of the style picker and used (its tile and the canvas draw
// it, its options show in the Properties of the style's row); changing the style keeps the layers
// and the values typed and puts the options back to their defaults; a value typed in the Data tab
// reaches the text the pack draws (an empty one takes the text away); hiding the style's row
// shows the layers on black; every change of them is one step of the history; the PNG export at
// each of the three sizes is drawn at that size, gives the same bytes each time and shows what
// the canvas shows; the style saved as a thumbnail style takes its pack along; and removing the
// pack in use asks first and leaves the thumbnail in Bold. Bold, Minimal and Stats panel are chosen
// in turn, each with its own options at their defaults and the layers kept. Screenshots go to
// test-results/e2e.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StoredLayoutPreset, ThumbnailDesign } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { thumbnailPackFile } from '../test-support/thumbnail-pack.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames } from './layout.ts';
import { layoutPresetNamed, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openThumbnailStudio } from './thumbnail-setup.ts';

let launched: LaunchedApp;
let page: Page;

const PACK_ID = 'example:thumbnail.probe';
const BOLD_ID = 'builtin:thumbnail.bold';
const MINIMAL_ID = 'builtin:thumbnail.minimal';
const PANEL_ID = 'builtin:thumbnail.panel';
/** The probe pack's fill colour. */
const BLUE: [number, number, number] = [0x20, 0x40, 0xc0];

/** The channels of a `#rrggbb` colour. */
const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

/** The thumbnail of the saved project. */
const thumbnailOf = (saved: SavedProject): ThumbnailDesign =>
  saved.project.thumbnail as unknown as ThumbnailDesign;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openThumbnailStudio(launched);
  await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
  await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
  await page.waitForFunction(() =>
    document.querySelector('[data-thumb="data-strip"]')?.textContent?.includes('Thumbnail Song'),
  );
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The colour of the canvas at the point (`fx`, `fy`), fractions of its size. */
function canvasPixel(fx: number, fy: number): Promise<[number, number, number]> {
  return page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('.thumb-canvas')!;
      const [r, g, b] = canvas
        .getContext('2d')!
        .getImageData(Math.floor(x! * canvas.width), Math.floor(y! * canvas.height), 1, 1).data;
      return [r!, g!, b!] as [number, number, number];
    },
    [fx, fy],
  );
}

/** How many pixels of the canvas, in the box (fractions of its size), are nearly white. */
function whitePixels(box: { x0: number; y0: number; x1: number; y1: number }): Promise<number> {
  return page.evaluate((area) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.thumb-canvas')!;
    const x = Math.floor(area.x0 * canvas.width);
    const y = Math.floor(area.y0 * canvas.height);
    const width = Math.floor((area.x1 - area.x0) * canvas.width);
    const height = Math.floor((area.y1 - area.y0) * canvas.height);
    const { data } = canvas.getContext('2d')!.getImageData(x, y, width, height);
    let white = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 235 && data[i + 1]! > 235 && data[i + 2]! > 235) white++;
    }
    return white;
  }, box);
}

/** Waits until the canvas at (`fx`, `fy`) is `colour`, within `by` of each channel. */
async function expectPixel(
  at: [number, number],
  colour: [number, number, number],
  by = 14,
): Promise<void> {
  await expect
    .poll(async () => {
      const found = await canvasPixel(at[0], at[1]);
      return found.every((channel, index) => Math.abs(channel - colour[index]!) <= by);
    })
    .toBe(true);
}

/** The region of the pack's title (a text 120 px high from y 200), clear of the layer's text. */
const PACK_TEXT = { x0: 0.03, y0: 0.29, x1: 0.97, y1: 0.42 };

/**
 * The Properties column is 300 px wide and nothing of the style's rows spills out of it: no
 * control reaches past the column's right edge, and the column does not scroll sideways.
 */
async function expectRowsFit(): Promise<void> {
  const found = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('[data-thumb="panel"]')!;
    const edge = body.getBoundingClientRect();
    const spilling = [...body.querySelectorAll<HTMLElement>('.studio-row > *')].filter(
      (node) => node.getBoundingClientRect().right > edge.right + 0.5,
    ).length;
    return {
      width: Math.round(edge.width),
      scrolls: body.scrollWidth > body.clientWidth,
      spilling,
    };
  });
  expect(found.width).toBeGreaterThanOrEqual(298);
  expect(found.width).toBeLessThanOrEqual(300);
  expect(found.scrolls).toBe(false);
  expect(found.spilling).toBe(0);
}

const STYLE_TILE = (id: string) => `[data-thumb="styles"] [data-style="${id}"]`;
const UNDO = '[data-thumb="undo"]';

describe('a pack of a thumbnail', () => {
  it('is imported from the "+" of the style picker, drawn as a tile, and used by the canvas', async () => {
    const file = path.join(launched.tempDir, 'probe.ordstyle');
    await writeFile(file, thumbnailPackFile());
    await answerImportDialog(launched.app, [file]);
    await page.click('[data-thumb="styles"] [data-studio="import-style-pack"]');
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    const summary = (await page.textContent('[data-field="pack-summary"]'))!;
    for (const text of [PACK_ID, 'Thumbnail', '1.0.0', 'CC0-1.0']) expect(summary).toContain(text);
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`${STYLE_TILE(PACK_ID)}[aria-pressed="true"]`);
    const saved = await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).styleId === PACK_ID,
    );
    // Every option at its default.
    expect(thumbnailOf(saved).options).toEqual({ colour: '#2040c0', size: 120 });
    expect(await page.textContent('[data-thumb="layers"] [data-layer="style"]')).toContain(
      'Style · Probe probe',
    );
    // The canvas shows the pack's fill, and the pack's title in white.
    await expectPixel([0.02, 0.02], BLUE);
    await expect.poll(() => whitePixels(PACK_TEXT)).toBeGreaterThan(300);
    // The tile is the same picture, small: the fill at its corner (drawn a moment after the tile).
    const tileCanvas = page.locator(`${STYLE_TILE(PACK_ID)} canvas`);
    expect(
      await tileCanvas.evaluate((node) => [
        (node as HTMLCanvasElement).width,
        (node as HTMLCanvasElement).height,
      ]),
    ).toEqual([320, 180]);
    await expect
      .poll(() =>
        tileCanvas.evaluate((node) => {
          const [r, g, b, a] = (node as HTMLCanvasElement)
            .getContext('2d')!
            .getImageData(4, 4, 1, 1).data;
          return a === 255 && b! > 150 && r! < 80 && g! < 110;
        }),
      )
      .toBe(true);
    // The form of the pack is the Properties of the style's row; its info is the tip of its tile.
    const panel = (await page.textContent('[data-thumb="panel"]'))!;
    for (const text of ['Fill colour', 'Text size', 'Reset options']) {
      expect(panel).toContain(text);
    }
    const about = (await page.getAttribute(`[data-style="${PACK_ID}"]`, 'data-tip'))!;
    for (const text of [PACK_ID, 'Needs']) expect(about).toContain(text);
    await shot('thumbnail-style-pack');
  });

  it('takes an option, one step of the history, and Reset options is another', async () => {
    const full = await whitePixels(PACK_TEXT);
    await page.fill('[data-thumb="panel"] [data-field="option-size"]', '60');
    await page.press('[data-thumb="panel"] [data-field="option-size"]', 'Tab');
    await savedProjectWhen(page, (project) => thumbnailOf(project).options.size === 60);
    // The text is smaller now: a quarter of the pixels, about.
    await expect.poll(() => whitePixels(PACK_TEXT)).toBeLessThan(full * 0.5);
    await page.click('[data-studio="reset-style-options"]');
    await savedProjectWhen(page, (project) => thumbnailOf(project).options.size === 120);
    await page.click(UNDO);
    await page.waitForSelector('.toast >> text=Undid: Reset options of Thumbnail');
    await savedProjectWhen(page, (project) => thumbnailOf(project).options.size === 60);
    await page.click(UNDO);
    await page.waitForSelector('.toast >> text=Undid: Option of Thumbnail');
    await savedProjectWhen(page, (project) => thumbnailOf(project).options.size === 120);
    await expect.poll(() => whitePixels(PACK_TEXT)).toBe(full);
  });

  it('keeps the layers and the typed values when the style is changed, and puts the options back', async () => {
    await page.click('[data-thumb-add="text"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="user-1"]');
    await page.click('[data-thumb="layers"] [data-layer="style"]');
    await page.fill('[data-thumb="panel"] [data-field="option-size"]', '80');
    await page.press('[data-thumb="panel"] [data-field="option-size"]', 'Tab');
    const before = await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).options.size === 80,
    );
    expect(thumbnailOf(before).layers.map((layer) => layer.id)).toEqual(['user-1']);
    await page.click(STYLE_TILE(BOLD_ID));
    const bold = await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).styleId === BOLD_ID,
    );
    expect(thumbnailOf(bold).layers).toEqual(thumbnailOf(before).layers);
    expect(thumbnailOf(bold).fields).toEqual(thumbnailOf(before).fields);
    // Bold's options, at their defaults (the probe's are not its).
    expect(thumbnailOf(bold).options).toMatchObject({ dim: 30, big: 'pp', upper: true });
    expect(thumbnailOf(bold).options).not.toHaveProperty('colour');
    await shot('thumbnail-style-bold-with-layer');
    // Back to the pack: its options are at their defaults, the layer is still there.
    await page.click(STYLE_TILE(PACK_ID));
    const back = await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).styleId === PACK_ID,
    );
    expect(thumbnailOf(back).options).toEqual({ colour: '#2040c0', size: 120 });
    expect(thumbnailOf(back).layers).toEqual(thumbnailOf(before).layers);
    await expectPixel([0.02, 0.02], BLUE);
    // The layer's text is drawn over the pack's picture.
    await expect
      .poll(() => whitePixels({ x0: 0.36, y0: 0.46, x1: 0.64, y1: 0.54 }))
      .toBeGreaterThan(100);
  });

  it('draws what is typed in the Data tab as the pack’s text, and nothing for an empty value', async () => {
    await page.click('.thumb-insp [data-tab="data"]');
    const written = await whitePixels(PACK_TEXT);
    expect(written).toBeGreaterThan(300);
    await page.uncheck('[data-thumb-from-source="title"]');
    await page.fill('[data-thumb-manual="title"]', 'Hi');
    await page.press('[data-thumb-manual="title"]', 'Tab');
    // Two letters in place of "Thumbnail Song".
    await expect.poll(() => whitePixels(PACK_TEXT)).toBeLessThan(written * 0.5);
    expect(await whitePixels(PACK_TEXT)).toBeGreaterThan(100);
    const typed = await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).fields.title?.kind === 'manual',
    );
    expect(thumbnailOf(typed).fields.title).toEqual({ kind: 'manual', value: 'Hi' });
    await page.fill('[data-thumb-manual="title"]', '');
    await page.press('[data-thumb-manual="title"]', 'Tab');
    await expect.poll(() => whitePixels(PACK_TEXT)).toBe(0);
    // Back to the source's.
    await page.check('[data-thumb-from-source="title"]');
    await expect.poll(() => whitePixels(PACK_TEXT)).toBe(written);
    await page.click('.thumb-insp [data-tab="properties"]');
  });

  it('hides the style, which shows the layers on black, and brings it back with undo', async () => {
    await page.click('[data-thumb="layers"] [data-layer="style"] [data-toggle="visible"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][data-hidden="true"]');
    const hidden = await savedProjectWhen(page, (project) => thumbnailOf(project).styleHidden);
    expect(thumbnailOf(hidden).layers).toHaveLength(1);
    await expectPixel([0.02, 0.02], [0, 0, 0], 4);
    expect(await whitePixels(PACK_TEXT)).toBe(0);
    // The layer, still there, is drawn on black.
    await expect
      .poll(() => whitePixels({ x0: 0.36, y0: 0.46, x1: 0.64, y1: 0.54 }))
      .toBeGreaterThan(100);
    await shot('thumbnail-style-hidden');
    await page.click(UNDO);
    await page.waitForSelector('.toast >> text=Undid: Hide Style');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][data-hidden="false"]');
    await expectPixel([0.02, 0.02], BLUE);
    await page.click('[data-thumb="redo"]');
    await expectPixel([0.02, 0.02], [0, 0, 0], 4);
    await page.click(UNDO);
    await expectPixel([0.02, 0.02], BLUE);
  });

  it('takes back a change of style with undo', async () => {
    await page.click(STYLE_TILE(BOLD_ID));
    await page.waitForSelector(`${STYLE_TILE(BOLD_ID)}[aria-pressed="true"]`);
    await page.click(UNDO);
    await page.waitForSelector('.toast >> text=Undid: Style of Thumbnail');
    await page.waitForSelector(`${STYLE_TILE(PACK_ID)}[aria-pressed="true"]`);
    await expectPixel([0.02, 0.02], BLUE);
  });

  it('switches between the three built-in styles, keeping the layers and putting the options back', async () => {
    const before = thumbnailOf(
      await savedProjectWhen(page, (project) => thumbnailOf(project).styleId === PACK_ID),
    );
    const accent = hexToRgb(await page.inputValue('[data-thumb="accent"]'));
    // A tile for each built-in style: the three of the first kind, then the four of the sets.
    expect(
      await page
        .locator('[data-thumb="styles"] [data-style^="builtin:"]')
        .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.style)),
    ).toEqual([
      BOLD_ID,
      MINIMAL_ID,
      PANEL_ID,
      'builtin:thumbnail.arc',
      'builtin:thumbnail.block',
      'builtin:thumbnail.hairline',
      'builtin:thumbnail.arcade',
    ]);
    // Minimal: its options at their defaults, the layer and the fields still there, its divider
    // (a short bar of the accent in the middle) drawn.
    await page.click(STYLE_TILE(MINIMAL_ID));
    const minimal = thumbnailOf(
      await savedProjectWhen(page, (project) => thumbnailOf(project).styleId === MINIMAL_ID),
    );
    expect(minimal.options).toEqual({
      accent: 'accent',
      dim: 62,
      blur: 8,
      avatar: true,
      divider: true,
      mods: 'outline',
    });
    expect(minimal.layers).toEqual(before.layers);
    expect(minimal.fields).toEqual(before.fields);
    await expectPixel([0.5, 0.585], accent, 24);
    await expectPixel([0.02, 0.02], [0, 0, 0], 70);
    // What the style says about itself is the tip of its tile.
    expect(
      await page.getAttribute('[data-style="builtin:thumbnail.minimal"]', 'data-tip'),
    ).toContain('builtin:thumbnail.minimal');
    expect(await page.locator('[data-studio="remove-style-pack"]').count()).toBe(0);
    await expectRowsFit();
    // The accent is a swatch beside the theme's role; a label with help is underlined with dots;
    // what the style needs is in the tip of its tile.
    expect(await page.locator('[data-thumb="panel"] .studio-swatch').count()).toBe(1);
    expect(await page.textContent('[data-thumb="panel"] [data-select="option-accent"]')).toContain(
      'Theme accent',
    );
    expect(
      await page.locator('[data-thumb="panel"] .studio-row__label--help').count(),
    ).toBeGreaterThan(0);
    expect(
      await page.getAttribute('[data-style="builtin:thumbnail.minimal"]', 'data-tip'),
    ).toContain('performance, online');
    await shot('thumbnail-style-minimal');
    // An option of it: the divider off takes the bar away.
    await page.click('[data-thumb="panel"] [data-switch="option-divider"]');
    await savedProjectWhen(page, (project) => thumbnailOf(project).options.divider === false);
    await expect
      .poll(async () => {
        const found = await canvasPixel(0.5, 0.585);
        return found.every((channel, index) => Math.abs(channel - accent[index]!) <= 24);
      })
      .toBe(false);
    // Stats panel: the options of Minimal are gone, its own at their defaults, the layer kept.
    await page.click(STYLE_TILE(PANEL_ID));
    const panel = thumbnailOf(
      await savedProjectWhen(page, (project) => thumbnailOf(project).styleId === PANEL_ID),
    );
    expect(panel.options).toEqual({
      accent: 'accent',
      side: 'right',
      opacity: 90,
      rank: true,
      avatar: true,
    });
    expect(panel.layers).toEqual(before.layers);
    // The panel is on the right: its stripe is the accent, the left of the canvas is the picture.
    await expectPixel([0.6445, 0.5], accent, 24);
    await expectRowsFit();
    await shot('thumbnail-style-panel');
    await page.click('[data-thumb="panel"] [data-segmented="option-side"] [data-value="left"]');
    await savedProjectWhen(page, (project) => thumbnailOf(project).options.side === 'left');
    await expectPixel([0.3563, 0.5], accent, 24);
    await shot('thumbnail-style-panel-left');
    // Bold again, then the probe: each puts its own options back.
    await page.click(STYLE_TILE(BOLD_ID));
    const bold = thumbnailOf(
      await savedProjectWhen(page, (project) => thumbnailOf(project).styleId === BOLD_ID),
    );
    expect(bold.options).toMatchObject({ dim: 30, big: 'pp', upper: true });
    expect(bold.options).not.toHaveProperty('side');
    expect(bold.layers).toEqual(before.layers);
    await expectRowsFit();
    await shot('thumbnail-style-bold');
    await page.click(STYLE_TILE(PACK_ID));
    const back = thumbnailOf(
      await savedProjectWhen(page, (project) => thumbnailOf(project).styleId === PACK_ID),
    );
    expect(back.options).toEqual({ colour: '#2040c0', size: 120 });
    expect(back.layers).toEqual(before.layers);
    await expectPixel([0.02, 0.02], BLUE);
  });

  it('exports at each of the three sizes, the same bytes each time, showing what the canvas shows', async () => {
    const folder = path.join(launched.tempDir, 'style-thumbs');
    await mkdir(folder, { recursive: true });
    const sizes = [
      { index: 0, width: 1280, height: 720 },
      { index: 1, width: 1920, height: 1080 },
      { index: 2, width: 3840, height: 2160 },
    ];
    const exported: Buffer[] = [];
    for (const size of sizes) {
      await page.click('[data-select="thumb-size"] .select__btn');
      await page.click(`[data-select="thumb-size"] [role="option"][data-value="${size.index}"]`);
      const first = await exportTo(path.join(folder, `a-${size.width}.png`));
      const second = await exportTo(path.join(folder, `b-${size.width}.png`));
      expect(pngSize(first), `size ${size.index}`).toEqual({
        width: size.width,
        height: size.height,
      });
      expect(second.equals(first), `the same bytes at ${size.width}`).toBe(true);
      exported.push(first);
    }
    // Drawn again at each size, not scaled: the larger files hold more than the smaller scaled up.
    expect(exported[2]!.length).toBeGreaterThan(exported[0]!.length);
    // What the canvas shows: the largest export, scaled to the canvas, is the canvas up to the
    // smoothing of the scaling.
    const difference = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const exportBitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.querySelector<HTMLCanvasElement>('.thumb-canvas')!;
      const scaled = document.createElement('canvas');
      scaled.width = canvas.width;
      scaled.height = canvas.height;
      const context = scaled.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(exportBitmap, 0, 0, canvas.width, canvas.height);
      const a = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const b = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let total = 0;
      for (let i = 0; i < a.length; i += 4) {
        total +=
          Math.abs(a[i]! - b[i]!) +
          Math.abs(a[i + 1]! - b[i + 1]!) +
          Math.abs(a[i + 2]! - b[i + 2]!);
      }
      return total / (a.length / 4) / 3;
    }, exported[2]!.toString('base64'));
    expect(difference).toBeLessThan(8);
    // The style hidden: exported on black too, the layers kept.
    await page.click('[data-thumb="layers"] [data-layer="style"] [data-toggle="visible"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][data-hidden="true"]');
    await page.click('[data-select="thumb-size"] .select__btn');
    await page.click('[data-select="thumb-size"] [role="option"][data-value="0"]');
    const black = await exportTo(path.join(folder, 'black.png'));
    expect(black.equals(exported[0]!)).toBe(false);
    await page.click(UNDO);
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][data-hidden="false"]');
    const again = await exportTo(path.join(folder, 'again.png'));
    expect(again.equals(exported[0]!)).toBe(true);
  });

  it('is saved with the thumbnail style, and its pack goes with it', async () => {
    await page.click('[data-thumb="save-style"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-style"][open]');
    await page.fill('[data-field="style-name"]', 'Probe look');
    await page.click('dialog[data-dialog="thumbnail-style"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-style"]', { state: 'detached' });
    const stored: StoredLayoutPreset = await layoutPresetNamed(page, 'Probe look');
    const thumb = stored.layoutPreset.parts.thumb!;
    expect(thumb.styleId).toBe(PACK_ID);
    expect(thumb.options).toEqual({ colour: '#2040c0', size: 120 });
    expect(thumb.layers.map((layer) => layer.id)).toEqual(['user-1']);
    const [pack] = stored.layoutPreset.stylePacks;
    expect(stored.layoutPreset.stylePacks).toHaveLength(1);
    expect(pack).toMatchObject({ id: PACK_ID, version: '1.0.0' });
    expect(pack!.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('asks before the pack in use is removed, and leaves the thumbnail drawn in Bold', async () => {
    await page.click('[data-thumb="layers"] [data-layer="style"]');
    await page.click('[data-studio="remove-style-pack"]');
    await page.waitForSelector('dialog[data-dialog="style-pack-remove"][open]');
    const text = (await page.textContent('dialog[data-dialog="style-pack-remove"]'))!;
    expect(text).toContain('Thumbnail');
    expect(text).toContain('will fall back to the default style');
    expect(text).toContain('Probe look');
    await page.click('dialog[data-dialog="style-pack-remove"] [data-action="confirm"]');
    await page.waitForSelector('.studio-problem');
    expect(await page.textContent('.studio-problem')).toContain(PACK_ID);
    expect((await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id)).toEqual([]);
    // The project still names the pack; the canvas draws Bold (its dark band, not the pack's blue).
    const saved = await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).styleId === PACK_ID,
    );
    expect(thumbnailOf(saved).layers).toHaveLength(1);
    await expect
      .poll(async () => {
        const [r, , b] = await canvasPixel(0.5, 0.97);
        return r < 40 && b < 60;
      })
      .toBe(true);
    expect(await page.locator('[data-thumb="styles"] [aria-pressed="true"]').count()).toBe(0);
    await shot('thumbnail-style-removed');
  });
});

async function shot(name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await nextFrames(page);
  await saveShot(page, name);
}

/** Answers the next save dialog with `file`. */
async function answerSaveDialog(file: string): Promise<void> {
  await launched.app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: target,
    })) as unknown as typeof dialog.showSaveDialog;
  }, file);
}

/** Exports the thumbnail to `file` (the save dialog answered), waiting for it to be saved. */
async function exportTo(file: string): Promise<Buffer> {
  await answerSaveDialog(file);
  await page.click('[data-thumb="export"]');
  await page.waitForSelector(`.toast >> text=/Saved ${path.basename(file).replace('.', '\\.')}/`);
  return readFile(file);
}

/** The width and height a PNG's header gives. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}
