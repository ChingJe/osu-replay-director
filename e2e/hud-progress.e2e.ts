// End-to-end check of the song progress pie: its edge is smooth (pixels between the background and
// the pie's colour along the arc and the straight edges, which the renderer's hard-edged vector
// drawing would not give), and the same frame draws the same pixels every time. A 4x zoom of the
// pie is kept in test-results/e2e (set ORD_PIE_LABEL to name the file, to compare two builds).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForStableLayout } from './layout.ts';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, playbackSnapshot } from './player.ts';
import { openAutoPlay } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoPlay(launched);
  // As large as the window gets, so that the pie is drawn with as many pixels as it can have.
  await page.setViewportSize({ width: 2560, height: 1440 });
  await waitForStableLayout(page, ['canvas.game-canvas']);
});

afterAll(async () => {
  await launched?.close();
});

interface PieShot {
  /** The pie's bounding box in the screenshot, px; null when none was found. */
  box: { x: number; y: number; width: number; height: number } | null;
  /** Pixels of the pie's box that are grey between the background and the pie's colour. */
  soft: number;
  /** The box's pixels, RGBA, for comparing two shots. */
  pixels: number[];
  /** The box zoomed four times (nearest neighbour), as a PNG data URL. */
  zoom: string;
}

/** Looks at a screenshot of the playback for the pie: the grey disk part left of the accuracy. */
async function lookForPie(png: Buffer): Promise<PieShot> {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const grey = (x: number, y: number): number | null => {
      const at = (y * width + x) * 4;
      const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!];
      return Math.abs(r - g) < 6 && Math.abs(g - b) < 6 ? r : null;
    };
    // The pie's fill is white at 60 %: a flat grey of about 153 on the black background. It is
    // the largest connected patch of that grey in the upper right of the frame.
    const seen = new Uint8Array(width * height);
    let best: { minX: number; minY: number; maxX: number; maxY: number; size: number } | null =
      null;
    for (let y = 0; y < height * 0.4; y++) {
      for (let x = Math.floor(width * 0.55); x < width; x++) {
        const value = grey(x, y);
        if (seen[y * width + x] || value === null || value < 146 || value > 160) continue;
        const stack = [[x, y]] as [number, number][];
        seen[y * width + x] = 1;
        const patch = { minX: x, minY: y, maxX: x, maxY: y, size: 0 };
        while (stack.length > 0) {
          const [cx, cy] = stack.pop()!;
          patch.size++;
          patch.minX = Math.min(patch.minX, cx);
          patch.maxX = Math.max(patch.maxX, cx);
          patch.minY = Math.min(patch.minY, cy);
          patch.maxY = Math.max(patch.maxY, cy);
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[ny * width + nx]) continue;
            const next = grey(nx, ny);
            if (next === null || next < 146 || next > 160) continue;
            seen[ny * width + nx] = 1;
            stack.push([nx, ny]);
          }
        }
        if (best === null || patch.size > best.size) best = patch;
      }
    }
    if (best === null) return { box: null, soft: 0, pixels: [], zoom: '' };
    // The box, with room for the border ring and the soft edge around the fill.
    const pad = 4;
    const x0 = Math.max(0, best.minX - pad);
    const y0 = Math.max(0, best.minY - pad);
    const x1 = Math.min(width - 1, best.maxX + pad);
    const y1 = Math.min(height - 1, best.maxY + pad);
    const box = { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
    let soft = 0;
    const pixels: number[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const at = (y * width + x) * 4;
        pixels.push(data[at]!, data[at + 1]!, data[at + 2]!, data[at + 3]!);
        const value = grey(x, y);
        if (value !== null && value > 12 && value < 140) soft++;
      }
    }
    const zoomed = document.createElement('canvas');
    zoomed.width = box.width * 4;
    zoomed.height = box.height * 4;
    const zoomCtx = zoomed.getContext('2d')!;
    zoomCtx.imageSmoothingEnabled = false;
    zoomCtx.drawImage(
      canvas,
      box.x,
      box.y,
      box.width,
      box.height,
      0,
      0,
      zoomed.width,
      zoomed.height,
    );
    return { box, soft, pixels, zoom: zoomed.toDataURL('image/png') };
  }, png.toString('base64'));
}

async function shotAt(time: number): Promise<PieShot> {
  const { range } = (await playbackSnapshot(page))!;
  await clickTimeline(page, time, range);
  const png = await page.locator('canvas.game-canvas').screenshot();
  return lookForPie(png);
}

describe('the song progress pie', () => {
  it('has a smooth edge along its arc and its straight edges', async () => {
    const { range } = (await playbackSnapshot(page))!;
    // Four fifths through the play: most of the disk, with an arc and two straight edges.
    const shot = await shotAt(range.start + (range.end - range.start) * 0.8);
    expect(shot.box).not.toBeNull();
    const label = process.env.ORD_PIE_LABEL ?? 'after';
    await mkdir(screenshotDir, { recursive: true });
    await writeFile(
      path.join(screenshotDir, `hud-progress-pie-${label}.png`),
      Buffer.from(shot.zoom.split(',')[1]!, 'base64'),
    );
    // The edge of the fill (its arc and two straight edges) is a few times the box's width in
    // pixels; with hard edges none of them is between the background and the fill's grey.
    expect(shot.soft, `the pie's box is ${JSON.stringify(shot.box)}`).toBeGreaterThan(
      shot.box!.width * 2,
    );
  });

  it('draws the same frame with the same pixels every time', async () => {
    const { range } = (await playbackSnapshot(page))!;
    const at = range.start + (range.end - range.start) * 0.62;
    const first = await shotAt(at);
    // Away and back: the pie is drawn again for the same progress.
    await shotAt(range.start + (range.end - range.start) * 0.1);
    const again = await shotAt(at);
    expect(first.box).toEqual(again.box);
    expect(again.pixels).toEqual(first.pixels);
  });
});
