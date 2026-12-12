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
// This runs at 1 and 2 pixels to the pack's pixel (1080p and 4K), and the shapes at a fractional
// place, a group scaled up, a translucent fill and a polygon with a gradient also at 1.5 and 2.5.
// A slanted plate (a label) is read back along the column where its two ends met, which had a
// seam when it was a rectangle and two triangles. Pictures of the old and the new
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

/**
 * A page that has drawn nothing yet. The frames of a 4K run are large and the browser gives a
 * page only so much memory for canvases and textures before it draws nothing, so each group of
 * checks reloads the page for itself.
 */
async function freshPage(): Promise<void> {
  await harness.page.reload();
  await harness.page.waitForFunction('window.__shapeEdges !== undefined');
}

type Json = Record<string, unknown>;

let made = 0;

/** The json of a pack of a thumbnail (1280 × 720) of format version `formatVersion` drawing `root`. */
function thumbnailJson(id: string, root: Json[], formatVersion: number): Json {
  return {
    format: 'osu-replay-director/style',
    formatVersion,
    id,
    type: 'thumbnail',
    name: 'Edges',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 1280, height: 720, resize: 'scale' },
    place: { x: 0, y: 0 },
    root,
  };
}

/**
 * A pack of a thumbnail drawing `root`, as anyone's pack is checked. It is of the first format
 * version unless it uses what a later one added (`plate.slant` needs version 3).
 */
function thumbnail(root: Json[], formatVersion = 1): StylePackManifest {
  const json = thumbnailJson(`test:thumbnail.edges-${made++}`, root, formatVersion);
  const result = validateStylePack(JSON.parse(JSON.stringify(json)), []);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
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
  /** The densities to draw at (1 and 2 when left out). */
  readonly densities?: readonly number[];
  /** The most the shape covers of a pixel (a translucent fill covers its opacity); 1 when left out. */
  readonly opacity?: number;
  /** How far a colour may differ from what Pixi's own drawing gives, 0–255 a channel; 0 when left out. */
  readonly tolerance?: number;
  /** For a polygon with a gradient fill: where the gradient is read back (see its test). */
  readonly gradientRun?: boolean;
  /**
   * How far, in output pixels, from the edge a pixel must be to have to equal Pixi's hard
   * edge's pixel (1.5 when left out): a shape between the pixels has its hard edge moved by up
   * to a pixel more.
   */
  readonly margin?: number;
}

/** The box round a shape, on whole pixels of the pack (the shape may lie between them). */
const CROP = (x: number, y: number, width: number, height: number) => {
  const left = Math.floor(x - 10);
  const top = Math.floor(y - 10);
  return {
    x: left,
    y: top,
    width: Math.ceil(x + width + 10) - left,
    height: Math.ceil(y + height + 10) - top,
  };
};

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
  {
    // Between the pixels of the output, in both directions.
    name: 'rounded-rect-between-pixels',
    root: [
      {
        type: 'rect',
        x: 560.37,
        y: 240.63,
        width: 200.4,
        height: 160.3,
        radius: 40,
        fill: '#33cc66',
      },
    ],
    crop: CROP(560.37, 240.63, 200.4, 160.3),
    distance: (x, y) => roundedRectDistance(x, y, 560.37, 240.63, 200.4, 160.3, 40),
    area: 200.4 * 160.3 - (4 - Math.PI) * 40 * 40,
    partly: 0.1,
    margin: 2.5,
  },
  {
    // A circle at a place and a size that fall between the pixels, at fractional densities.
    name: 'circle-fractional-density',
    root: [{ type: 'ellipse', x: 300.3, y: 240.7, width: 150.5, height: 150.5, fill: '#3388ff' }],
    crop: CROP(300.3, 240.7, 150.5, 150.5),
    distance: (x, y) => Math.abs(Math.hypot(x - 375.55, y - 315.95) - 75.25),
    area: Math.PI * 75.25 * 75.25,
    partly: 0.4,
    densities: [1.5, 2.5],
    margin: 2.5,
  },
  {
    // A fill that lets the background through.
    name: 'rounded-rect-translucent',
    root: [
      {
        type: 'rect',
        x: 800,
        y: 240,
        width: 200,
        height: 120,
        radius: 36,
        fill: 'alpha(#3388ff, 0.5)',
      },
    ],
    crop: CROP(800, 240, 200, 120),
    distance: (x, y) => roundedRectDistance(x, y, 800, 240, 200, 120, 36),
    area: 200 * 120 - (4 - Math.PI) * 36 * 36,
    partly: 0.1,
    opacity: 0.5,
    // The two draw the colour times its opacity in whole numbers: they may differ by one in a channel.
    tolerance: 2,
    densities: [1, 1.5, 2],
  },
  {
    // A group scaled up by 1.5: its shapes are drawn finer, so that they are as sharp as at 1.
    name: 'scaled-group',
    root: [
      {
        type: 'group',
        x: 60,
        y: 480,
        width: 250,
        height: 100,
        origin: [0, 0],
        scale: 1.5,
        children: [
          { type: 'ellipse', x: 0, y: 0, width: 100, height: 100, fill: '#ffaa22' },
          { type: 'rect', x: 120, y: 10, width: 130, height: 60, radius: 20, fill: '#aa55ff' },
        ],
      },
    ],
    crop: CROP(60, 480, 375, 150),
    distance: (x, y) =>
      Math.min(
        Math.abs(Math.hypot(x - 135, y - 555) - 75),
        roundedRectDistance(x, y, 240, 495, 195, 90, 30),
      ),
    area: Math.PI * 75 * 75 + 195 * 90 - (4 - Math.PI) * 30 * 30,
    partly: 0.1,
    densities: [1, 1.5, 2],
  },
  {
    // The points do not fill the box of the node: the gradient lies over the points.
    name: 'polygon-gradient-in-a-box',
    root: [
      {
        type: 'polygon',
        x: 1060,
        y: 40,
        width: 160,
        height: 160,
        points: [
          [20, 20],
          [140, 60],
          [20, 100],
        ],
        fill: 'linear-gradient(90deg, #ff0000, #0000ff)',
      },
    ],
    crop: CROP(1060, 40, 160, 160),
    partly: 0.1,
    densities: [1, 1.5, 2],
    gradientRun: true,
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

/**
 * How many pixels have an alpha strictly between clear and `full` (255, or the alpha a translucent
 * fill has inside: a pixel at that alpha, give or take one for rounding, is not partly covered).
 */
function partial(pixels: Pixels, full = 255): number {
  let count = 0;
  const most = full === 255 ? 254 : full - 2;
  for (let at = 3; at < pixels.rgba.length; at += 4) {
    const alpha = pixels.rgba[at]!;
    if (alpha >= 1 && alpha <= most) count++;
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

/** The pixels where `a` and `b` differ by more than `tolerance` in a channel, as [x, y]. */
function differing(a: Pixels, b: Pixels, tolerance = 0): [number, number][] {
  const found: [number, number][] = [];
  for (let at = 0; at < a.rgba.length; at += 4) {
    if (
      [0, 1, 2, 3].some(
        (channel) => Math.abs(a.rgba[at + channel]! - b.rgba[at + channel]!) > tolerance,
      )
    ) {
      const index = at / 4;
      found.push([index % a.width, Math.floor(index / a.width)]);
    }
  }
  return found;
}

const DENSITIES = [1, 2];
const densitiesOf = (found: Case): readonly number[] => found.densities ?? DENSITIES;

for (const density of [...new Set([...DENSITIES, ...CASES.flatMap(densitiesOf)])].sort(
  (a, b) => a - b,
)) {
  describe(`the edges of the shapes of a style pack, ${density} pixel(s) to a pixel of the pack`, () => {
    beforeAll(freshPage, 120_000);
    for (const found of CASES.filter((entry) => densitiesOf(entry).includes(density))) {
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
          const full = Math.round(255 * (found.opacity ?? 1));
          expect(partial(old, full)).toBe(0);
          const edge = edgePixels(old).length;
          expect(edge).toBeGreaterThan(20);
          // Pixels on the old hard edge are now partly covered.
          expect(partial(smooth, full)).toBeGreaterThan(edge * found.partly);
        });

        it('leaves every pixel more than 1.5 px from the edge as it was', () => {
          const edge = edgePixels(old);
          const apart = differing(smooth, old, found.tolerance).filter(([x, y]) => {
            if (found.distance !== undefined) {
              const px = found.crop.x + (x + 0.5) / density;
              const py = found.crop.y + (y + 0.5) / density;
              return found.distance(px, py) * density > (found.margin ?? 1.5);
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
          const wanted = found.area * (found.opacity ?? 1);
          expect(Math.abs(covered / (density * density) / wanted - 1)).toBeLessThan(0.01);
        });

        it('has its gradient laid over the box of its points', () => {
          if (found.gradientRun !== true) return;
          // (Pixi's own gradient is not a reference here: the page's hard-edged copy of it
          // comes out one colour, or reversed.) It runs from one end of the points to the
          // other, not of the node's box (the triangle's points are at 1080–1200, in a box at
          // 1060–1220): red at its left edge, blue at its tip, across the row of the tip (100).
          const colourAt = (x: number, y: number): number[] => {
            const at =
              (Math.round((y - found.crop.y) * density) * smooth.width +
                Math.round((x - found.crop.x) * density)) *
              4;
            return [...smooth.rgba.subarray(at, at + 4)];
          };
          const [nearLeft, nearTip] = [colourAt(1084, 100), colourAt(1196, 100)];
          expect(nearLeft[0]).toBeGreaterThan(235);
          expect(nearLeft[2]).toBeLessThan(20);
          expect(nearTip[2]).toBeGreaterThan(220);
          expect(nearTip[0]).toBeLessThan(35);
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

// A label of the Arcade look is a parallelogram: one plate with a slant. Drawn as a rectangle
// between two triangles, the antialiased edges of the three met at the column where the
// triangles ended and left a light or dark line there when that column was not on a pixel's edge.
describe('the slanted plate of a label has no seam where its ends were', () => {
  const SLANT = 14;
  const FILL = [255, 136, 0];
  const XS = [100, 100.37, 100.5, 100.81, 101.25];
  const plate = (x: number): StylePackManifest =>
    thumbnail(
      [
        {
          type: 'text',
          text: 'Score',
          x,
          y: 300,
          size: 30,
          weight: 700,
          colour: 'alpha(#000000, 0)',
          align: 'left',
          valign: 'middle',
          plate: { fill: '#ff8800', radius: 0, padding: [SLANT, 0], height: 44, slant: SLANT },
        },
      ],
      3,
    );
  /**
   * The pixels well inside the parallelogram of a label, in the rows near its middle, that are not
   * the plate's colour (the ends of an old label met its middle somewhere in them); with where
   * they are.
   */
  async function seam(manifest: StylePackManifest, x: number, density: number): Promise<string[]> {
    const crop = { x: 60, y: 270, width: 240, height: 60 };
    const pictures = await harness.page.evaluate((shot) => window.__shapeEdges!.draw(shot), {
      manifest,
      density,
      crop,
    });
    const pixels = decode(pictures.smooth);
    const at = (px: number, py: number): number =>
      (Math.round(py * density) * pixels.width + Math.round(px * density)) * 4;
    const colour = (px: number, py: number): number[] => [
      ...pixels.rgba.subarray(at(px, py), at(px, py) + 4),
    ];
    // The plate's rows: those of the column well inside it, which are solid.
    const inside = x - crop.x + 8;
    const solid = [...Array(crop.height).keys()].filter(
      (row) => colour(inside, row + 0.5)[3] === 255,
    );
    expect(solid.length, 'the plate is drawn').toBeGreaterThan(30);
    const [top, bottom] = [solid[0]!, solid[solid.length - 1]! + 1];
    expect(bottom - top).toBeCloseTo(44, 0);
    const middle = (top + bottom) / 2;
    const interior = colour(inside, middle);
    expect(interior.slice(0, 3)).toEqual(FILL);
    // The row of the middle is solid from one slanted edge to the other; so are the rows from
    // 30 to 50 % down, from 5 px inside the edge at the middle row (the edge leans 14 px over
    // the whole height). Wherever the two ends met the middle, they are in between.
    let left = 0;
    while (left < crop.width && colour(left, middle)[3] === 0) left++;
    let right = crop.width - 1;
    while (right > 0 && colour(right, middle)[3] === 0) right--;
    const found: string[] = [];
    for (
      let row = top + 0.3 * (bottom - top);
      row <= top + 0.5 * (bottom - top);
      row += 1 / density
    ) {
      for (let across = left + 5; across <= right - 5; across += 1 / density) {
        if (colour(across, row).join() !== interior.join()) {
          found.push(`column ${across}, row ${row}: ${colour(across, row)}`);
        }
      }
    }
    return found;
  }

  for (const density of [1, 1.5, 2]) {
    describe(`${density} pixel(s) to a pixel of the pack`, () => {
      beforeAll(freshPage, 120_000);

      for (const x of XS) {
        it(`at x ${x}`, async () => {
          expect(await seam(plate(x), x, density)).toEqual([]);
        });
      }
    });
  }
});

// The stroke of a plate is drawn inside its outline whatever the plate's shape: a slanted one has
// the same band along its top and bottom as a rectangle with the same stroke, a band along its
// slanted ends that is as thick as that measured across the edge, and nothing outside its outline.
describe('the stroke of a slanted plate is drawn inside it, as a rectangle’s is', () => {
  const SLANT = 14;
  const LINE = 4;
  const HEIGHT = 44;
  const CROP = { x: 60, y: 270, width: 240, height: 140 };
  const label = (y: number, slant: number): Json => ({
    type: 'text',
    text: 'Score',
    x: 100,
    y,
    size: 30,
    weight: 700,
    colour: 'alpha(#000000, 0)',
    align: 'left',
    valign: 'middle',
    plate: {
      fill: '#ff8800',
      radius: 0,
      padding: [SLANT, 0],
      height: HEIGHT,
      ...(slant > 0 ? { slant } : {}),
      stroke: { width: LINE, colour: '#00ff00' },
    },
  });
  const isStroke = (c: number[]): boolean => c[3] === 255 && c[1]! > 200 && c[0]! < 80;
  const isAnything = (c: number[]): boolean => c[3]! > 0;

  async function drawn(root: Json[], density: number, name: string) {
    const pictures = await harness.page.evaluate((shot) => window.__shapeEdges!.draw(shot), {
      manifest: thumbnail(root, 3),
      density,
      crop: CROP,
    });
    const png = Buffer.from(pictures.comparison.split(',')[1]!, 'base64');
    for (const dir of [
      outDir,
      ...(extraDir === undefined ? [] : [path.join(extraDir, 'shape-edges')]),
    ]) {
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, `${name}-${density}x.png`), png);
    }
    const pixels = decode(pictures.smooth);
    const colour = (px: number, py: number): number[] => {
      const at = (Math.round(py * density) * pixels.width + Math.round(px * density)) * 4;
      return [...pixels.rgba.subarray(at, at + 4)];
    };
    return colour;
  }

  /** The length, in pixels of the pack, of the run of `test` pixels along a line from `from`. */
  function run(
    colour: (x: number, y: number) => number[],
    test: (c: number[]) => boolean,
    from: [number, number],
    step: [number, number],
    density: number,
  ): number {
    let count = 0;
    for (let i = 0; i < 400 * density; i++) {
      const at: [number, number] = [
        from[0] + (step[0] * i) / density,
        from[1] + (step[1] * i) / density,
      ];
      if (!test(colour(at[0], at[1]))) break;
      count++;
    }
    return count / density;
  }

  it('keeps a steep slant’s stroke inside its outline, which a bow-tie would not', async () => {
    // A plate about 110 wide and 10 high with a slant of 90, and a line of 4.
    const steep = {
      type: 'text',
      text: 'Score',
      x: 100,
      y: 300,
      size: 30,
      weight: 700,
      colour: 'alpha(#000000, 0)',
      align: 'left',
      valign: 'middle',
      plate: {
        fill: '#ff8800',
        padding: [40, 0],
        height: 10,
        slant: 90,
        stroke: { width: 4, colour: '#00ff00' },
      },
    };
    await freshPage();
    const colour = await drawn([steep], 2, 'slanted-plate-stroke-steep');
    // Rows through the plate: stroke-coloured pixels lie only where the plate is, and the
    // plate's top row is stroke from its top-left corner to its top-right one.
    let stroke = 0;
    for (let row = 0; row < 140; row += 0.5) {
      for (let across = 0; across < 240; across += 0.5) {
        const c = colour(across, row);
        if (isStroke(c)) stroke++;
        else if (isAnything(c) && c[3] === 255) expect([c[0], c[1], c[2]]).toEqual([255, 136, 0]);
      }
    }
    expect(stroke).toBeGreaterThan(100);
  });

  for (const density of [1, 2]) {
    describe(`${density} pixel(s) to a pixel of the pack`, () => {
      beforeAll(freshPage, 120_000);

      it('has the band of a rectangle along its top and bottom and none outside its outline', async () => {
        const colour = await drawn(
          [label(300, SLANT), label(380, 0)],
          density,
          'slanted-plate-stroke',
        );
        for (const [y, name] of [
          [30, 'slanted'],
          [110, 'rectangle'],
        ] as const) {
          // Down the column well inside the plate, from its top edge.
          const column = 160 - CROP.x;
          let first = y - 30;
          while (!isAnything(colour(column, first))) first += 1 / density;
          const above = run(colour, isStroke, [column, first], [0, 1], density);
          expect(above, `${name} top band`).toBeGreaterThan(LINE - 0.6);
          expect(above, `${name} top band`).toBeLessThan(LINE + 0.6);
          // The plate is as tall as it says: the stroke does not grow it.
          const whole = run(colour, isAnything, [column, first], [0, 1], density);
          expect(whole, `${name} plate height`).toBeGreaterThan(HEIGHT - 1);
          expect(whole, `${name} plate height`).toBeLessThan(HEIGHT + 1);
        }
        // Along the row of the middle: the band is as thick across the slanted edge as the line.
        let left = 0;
        while (colour(left, 30)[3] !== 255) left += 1 / density;
        const across = run(colour, isStroke, [left, 30], [1, 0], density);
        const expected = (LINE * Math.hypot(SLANT, HEIGHT)) / HEIGHT;
        expect(across).toBeGreaterThan(expected - 1.6);
        expect(across).toBeLessThan(expected + 1.6);
        let flat = 0;
        while (colour(flat, 110)[3] !== 255) flat += 1 / density;
        expect(run(colour, isStroke, [flat, 110], [1, 0], density)).toBeGreaterThan(LINE - 1.1);
      });
    });
  }
});
