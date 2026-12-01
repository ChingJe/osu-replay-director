// End-to-end check of the edges of the shapes of a style pack (a real renderer, the page of
// `packages/web/test/shape-edges-harness/`): a circle, a polygon with a 45 degree edge and a rounded
// rectangle (a plain one, which is drawn as a stretched nine-slice, and one with a gradient and a
// stroke, which is drawn whole) are read back pixel by pixel and
//
// - have pixels between the background and the shape's colour along their edges, which Pixi's
//   hard-edged `Graphics` draws never had (the same shapes drawn that way are read back too);
// - leave every pixel farther than 1.5 px from the edge as it was: the same colour inside and
//   nothing outside;
// - cover the area they should (the edge is smooth, not shifted or fattened);
// - draw the same pixels when the frame is drawn twice, after a frame that moved and resized the
//   shapes with every picture of a shape let go of (what a seek leaves), and through `StillPack`.
//
// This runs at 1 and 2 pixels to the pack's pixel (1080p and 4K). Pictures of the old and the new
// edges, each enlarged, are kept in test-results/e2e/shape-edges (and in ORD_LOOK_SHOTS_DIR).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validateStylePack } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EdgePictures, Picture } from '../packages/web/test/shape-edges-harness/main.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { screenshotDir } from './launch.ts';

const outDir = path.join(screenshotDir, 'shape-edges');
const extraDir = process.env.ORD_LOOK_SHOTS_DIR;

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('shape-edges-harness', 'window.__shapeEdges !== undefined');
  await mkdir(outDir, { recursive: true });
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

type Json = Record<string, unknown>;

let made = 0;

/** A pack of a thumbnail (1280 × 720) drawing `root`. */
function thumbnail(root: Json[]): StylePackManifest {
  const json = {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: `test:thumbnail.edges-${made++}`,
    type: 'thumbnail',
    name: 'Edges',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 1280, height: 720, resize: 'scale' },
    place: { x: 0, y: 0 },
    root,
  };
  const checked = validateStylePack(JSON.parse(JSON.stringify(json)), []);
  if (!checked.ok) throw new Error(checked.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  return json as unknown as StylePackManifest;
}

interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Buffer;
}

function decode(picture: Picture): Pixels {
  return {
    width: picture.width,
    height: picture.height,
    rgba: Buffer.from(picture.data, 'base64'),
  };
}

/** A shape to draw: where it is (the crop is the box round it), and how to tell where its edge is. */
interface Case {
  readonly name: string;
  readonly root: Json[];
  readonly crop: { x: number; y: number; width: number; height: number };
  /** How far, in the pack's pixels, a point (in the crop's pixels) is from the shape's edge. */
  readonly distance?: (x: number, y: number) => number;
  /** The shape's area, square pack pixels, when the check of it applies. */
  readonly area?: number;
  /**
   * How many pixels are partly covered, at least, as a share of the pixels on the hard edge (which
   * has two to a row on a slant): a curve has one for most of them, a 45 degree edge through the
   * corners of the pixels one in a row, a straight edge on the pixel grid only at its corners.
   */
  readonly partly: number;
}

const CROP = (x: number, y: number, width: number, height: number) => ({
  x: x - 10,
  y: y - 10,
  width: width + 20,
  height: height + 20,
});

/** The distance from (`px`, `py`) to the segment from (`ax`, `ay`) to (`bx`, `by`). */
function segmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const along = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + along * dx), py - (ay + along * dy));
}

/** The distance from a point to the edge of a rounded rectangle (a signed distance, absolute). */
function roundedRectDistance(
  px: number,
  py: number,
  left: number,
  top: number,
  width: number,
  height: number,
  radius: number,
): number {
  const qx = Math.abs(px - (left + width / 2)) - (width / 2 - radius);
  const qy = Math.abs(py - (top + height / 2)) - (height / 2 - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return Math.abs(outside + Math.min(Math.max(qx, qy), 0) - radius);
}

const TRIANGLE = [
  [40, 40],
  [240, 40],
  [240, 240],
] as const;

const CASES: Case[] = [
  {
    name: 'polygon-45',
    root: [{ type: 'polygon', points: TRIANGLE, fill: '#ff8800' }],
    crop: CROP(40, 40, 200, 200),
    distance: (x, y) =>
      Math.min(
        ...TRIANGLE.map((from, at) => {
          const to = TRIANGLE[(at + 1) % TRIANGLE.length]!;
          return segmentDistance(x, y, from[0], from[1], to[0], to[1]);
        }),
      ),
    area: 200 * 200 * 0.5,
    partly: 0.1,
  },
  {
    name: 'circle',
    root: [{ type: 'ellipse', x: 300, y: 40, width: 200, height: 200, fill: '#3388ff' }],
    crop: CROP(300, 40, 200, 200),
    distance: (x, y) => Math.abs(Math.hypot(x - 400, y - 140) - 100),
    area: Math.PI * 100 * 100,
    partly: 0.4,
  },
  {
    name: 'rounded-rect',
    root: [{ type: 'rect', x: 560, y: 40, width: 200, height: 160, radius: 40, fill: '#33cc66' }],
    crop: CROP(560, 40, 200, 160),
    distance: (x, y) => roundedRectDistance(x, y, 560, 40, 200, 160, 40),
    area: 200 * 160 - (4 - Math.PI) * 40 * 40,
    partly: 0.1,
  },
  {
    // Longer than it is high: one picture stretched along it.
    name: 'bar',
    root: [{ type: 'rect', x: 40, y: 300, width: 700, height: 32, radius: 16, fill: '#ddddee' }],
    crop: CROP(40, 300, 700, 32),
    distance: (x, y) => roundedRectDistance(x, y, 40, 300, 700, 32, 16),
    area: 700 * 32 - (4 - Math.PI) * 16 * 16,
    partly: 0.03,
  },
  {
    // A gradient and a stroke outside: drawn whole, not as a nine-slice.
    name: 'rounded-gradient-stroke',
    root: [
      {
        type: 'rect',
        x: 820,
        y: 60,
        width: 200,
        height: 140,
        radius: [30, 10, 30, 10],
        fill: 'linear-gradient(135deg, #ff5577, #5577ff)',
        stroke: { width: 6, colour: '#ffffff', align: 'outside' },
      },
    ],
    crop: { x: 800, y: 40, width: 240, height: 180 },
    partly: 0.1,
  },
  {
    name: 'line',
    root: [
      {
        type: 'polygon',
        close: 'none',
        points: [
          [300, 360],
          [380, 440],
          [460, 360],
          [540, 440],
        ],
        stroke: { width: 10, colour: '#ffd200', cap: 'round', join: 'round' },
      },
    ],
    crop: { x: 270, y: 330, width: 300, height: 140 },
    partly: 0.3,
  },
];

async function draw(found: Case, density: number): Promise<EdgePictures> {
  const pictures = await harness.page.evaluate((shot) => window.__shapeEdges!.draw(shot), {
    manifest: thumbnail(found.root),
    density,
    crop: found.crop,
  });
  const label = `${found.name}-${density}x`;
  const png = Buffer.from(pictures.comparison.split(',')[1]!, 'base64');
  await writeFile(path.join(outDir, `${label}.png`), png);
  if (extraDir !== undefined) {
    await mkdir(path.join(extraDir, 'shape-edges'), { recursive: true });
    await writeFile(path.join(extraDir, 'shape-edges', `${label}.png`), png);
  }
  return pictures;
}

const alphaAt = (pixels: Pixels, x: number, y: number): number =>
  pixels.rgba[(y * pixels.width + x) * 4 + 3]!;

/** How many pixels have an alpha strictly between clear and solid. */
function partial(pixels: Pixels): number {
  let count = 0;
  for (let at = 3; at < pixels.rgba.length; at += 4) {
    const alpha = pixels.rgba[at]!;
    if (alpha >= 1 && alpha <= 254) count++;
  }
  return count;
}

/** The pixels of `pixels` that are on a hard edge: next to one with another alpha (or colour). */
function edgePixels(pixels: Pixels): [number, number][] {
  const found: [number, number][] = [];
  const same = (a: number, b: number): boolean => {
    for (let channel = 0; channel < 4; channel++) {
      if (Math.abs(pixels.rgba[a * 4 + channel]! - pixels.rgba[b * 4 + channel]!) > 24)
        return false;
    }
    return true;
  };
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      const at = y * pixels.width + x;
      const differs =
        (x > 0 && !same(at, at - 1)) ||
        (x < pixels.width - 1 && !same(at, at + 1)) ||
        (y > 0 && !same(at, at - pixels.width)) ||
        (y < pixels.height - 1 && !same(at, at + pixels.width));
      if (differs) found.push([x, y]);
    }
  }
  return found;
}

/** The pixels where `a` and `b` differ at all, as [x, y]. */
function differing(a: Pixels, b: Pixels): [number, number][] {
  const found: [number, number][] = [];
  for (let at = 0; at < a.rgba.length; at += 4) {
    if (
      a.rgba[at] !== b.rgba[at] ||
      a.rgba[at + 1] !== b.rgba[at + 1] ||
      a.rgba[at + 2] !== b.rgba[at + 2] ||
      a.rgba[at + 3] !== b.rgba[at + 3]
    ) {
      const index = at / 4;
      found.push([index % a.width, Math.floor(index / a.width)]);
    }
  }
  return found;
}

for (const density of [1, 2]) {
  describe(`the edges of the shapes of a style pack, ${density} pixel(s) to a pixel of the pack`, () => {
    for (const found of CASES) {
      describe(found.name, () => {
        let pictures: EdgePictures;
        let smooth: Pixels;
        let old: Pixels;
        beforeAll(async () => {
          pictures = await draw(found, density);
          smooth = decode(pictures.smooth);
          old = decode(pictures.old);
        });

        it('has pixels between the background and the shape along its edge, which a hard-edged shape has none of', () => {
          expect(partial(old)).toBe(0);
          const edge = edgePixels(old).length;
          expect(edge).toBeGreaterThan(20);
          // Pixels on the old hard edge are now partly covered.
          expect(partial(smooth)).toBeGreaterThan(edge * found.partly);
        });

        it('leaves every pixel more than 1.5 px from the edge as it was', () => {
          const edge = edgePixels(old);
          const apart = differing(smooth, old).filter(([x, y]) => {
            if (found.distance !== undefined) {
              const px = found.crop.x + (x + 0.5) / density;
              const py = found.crop.y + (y + 0.5) / density;
              return found.distance(px, py) * density > 1.5;
            }
            // For a shape whose edge is not worked out here: 2 px from every pixel on the hard edge.
            return edge.every(([ex, ey]) => Math.hypot(ex - x, ey - y) > 2);
          });
          // A gradient is not the same colour in the Pixi texture and on the canvas: only where
          // the shape is, or is not, counts there.
          const shapeless = found.name.includes('gradient')
            ? apart.filter(([x, y]) => alphaAt(smooth, x, y) !== alphaAt(old, x, y))
            : apart;
          expect(shapeless).toEqual([]);
        });

        it('covers the area of the shape', () => {
          if (found.area === undefined) return;
          let covered = 0;
          for (let at = 3; at < smooth.rgba.length; at += 4) covered += smooth.rgba[at]! / 255;
          expect(Math.abs(covered / (density * density) / found.area - 1)).toBeLessThan(0.01);
        });

        it('draws the same pixels again, after a seek and through StillPack', () => {
          expect(pictures.again.data === pictures.smooth.data).toBe(true);
          expect(pictures.seek.data === pictures.smooth.data).toBe(true);
          expect(pictures.still.data === pictures.smooth.data).toBe(true);
        });
      });
    }
  });
}
