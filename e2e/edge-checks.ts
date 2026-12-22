// What the end-to-end checks of the edges of a style pack's shapes and masks share
// (`shape-edges.e2e.ts`, `mask-edges.e2e.ts`, `rect-edges.e2e.ts`): the packs they draw, the pixels they read back from
// the page of `packages/web/test/shape-edges-harness/`, and the checks of an edge made for each
// case at each density.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { validateStylePack } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { EdgePictures, Picture } from '../packages/web/test/shape-edges-harness/main.ts';

export type Json = Record<string, unknown>;

const shotsDir = process.env.ORD_LOOK_SHOTS_DIR;
/** Whether the enlarged pictures of the edges are made: they are for people to look at. */
export const KEEPS_PICTURES = shotsDir !== undefined;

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
export function thumbnail(root: Json[], formatVersion = 1): StylePackManifest {
  const json = thumbnailJson(`test:thumbnail.edges-${made++}`, root, formatVersion);
  const result = validateStylePack(JSON.parse(JSON.stringify(json)), []);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  return json as unknown as StylePackManifest;
}

export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Buffer;
}

export function decode(picture: Picture): Pixels {
  return {
    width: picture.width,
    height: picture.height,
    rgba: Buffer.from(picture.data, 'base64'),
  };
}

/** A shape to draw: where it is (the crop is the box round it), and how to tell where its edge is. */
export interface Case {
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
  /** Whether the pack's `player.avatar` is the harness's own picture. */
  readonly picture?: boolean;
  /** What the old picture is (see `EdgeShot.old`): the hard-edged shapes when left out. */
  readonly old?: 'shapes' | 'masks' | 'borders';
}

/** The box round a shape, on whole pixels of the pack (the shape may lie between them). */
export const CROP = (x: number, y: number, width: number, height: number) => {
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
export function segmentDistance(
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
export function roundedRectDistance(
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

/**
 * The distance from a point to the edge of a rectangle whose corners have the radii `radii` (top
 * left, top right, bottom right, bottom left, each at most half the shorter side): the radius of
 * the corner of the quarter the point is in, as `roundedRectDistance` takes it.
 */
export function cornersDistance(
  px: number,
  py: number,
  left: number,
  top: number,
  width: number,
  height: number,
  radii: readonly [number, number, number, number],
): number {
  const right = px > left + width / 2;
  const below = py > top + height / 2;
  const radius = below ? radii[right ? 2 : 3] : radii[right ? 1 : 0];
  return roundedRectDistance(px, py, left, top, width, height, radius);
}

/**
 * Draws `found` at `density` on the harness's page and keeps the enlarged picture of its old and
 * new edges (see `keepPicture`).
 */
export async function drawCase(
  page: Page,
  found: Case,
  density: number,
  folder: string,
): Promise<EdgePictures> {
  const pictures = await page.evaluate((shot) => window.__shapeEdges!.draw(shot), {
    manifest: thumbnail(found.root),
    density,
    crop: found.crop,
    ...(found.picture === true ? { picture: true } : {}),
    ...(found.old === undefined ? {} : { old: found.old }),
    comparison: KEEPS_PICTURES,
  });
  await keepPicture(pictures.comparison, folder, `${found.name}-${Number(density.toFixed(3))}x`);
  return pictures;
}

/** Keeps a PNG data URL (null: there is none) as `name`.png in `folder` of ORD_LOOK_SHOTS_DIR. */
export async function keepPicture(url: string | null, folder: string, name: string): Promise<void> {
  if (shotsDir === undefined || url === null) return;
  const dir = path.join(shotsDir, folder);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${name}.png`), Buffer.from(url.split(',')[1]!, 'base64'));
}

const alphaAt = (pixels: Pixels, x: number, y: number): number =>
  pixels.rgba[(y * pixels.width + x) * 4 + 3]!;

/**
 * How many pixels have an alpha strictly between clear and `full` (255, or the alpha a translucent
 * fill has inside: a pixel at that alpha, give or take one for rounding, is not partly covered).
 */
export function partial(pixels: Pixels, full = 255): number {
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
export function differing(a: Pixels, b: Pixels, tolerance = 0): [number, number][] {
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

/**
 * The checks of the edges of `cases`, a group of them for each density they are drawn at (titled
 * by `title`): a fresh page (`fresh`) for each group, and each case drawn by `draw`. Every case
 *
 * - has pixels between the background and the shape along its edge, which the old hard-edged
 *   picture of it has none of;
 * - leaves every pixel more than 1.5 px (`margin`) from the edge as the old picture has it;
 * - covers the area it should (`area`): the edge is smooth, not shifted or fattened;
 * - draws the same pixels again, after a seek and through `StillPack`.
 */
export function edgeSuites(
  title: (density: number) => string,
  cases: readonly Case[],
  fresh: () => Promise<void>,
  draw: (found: Case, density: number) => Promise<EdgePictures>,
): void {
  for (const density of [...new Set([...DENSITIES, ...cases.flatMap(densitiesOf)])].sort(
    (a, b) => a - b,
  )) {
    edgeSuite(
      title(density),
      density,
      cases.filter((entry) => densitiesOf(entry).includes(density)),
      fresh,
      draw,
    );
  }
}

function edgeSuite(
  title: string,
  density: number,
  cases: readonly Case[],
  fresh: () => Promise<void>,
  draw: (found: Case, density: number) => Promise<EdgePictures>,
): void {
  describe(title, () => {
    beforeAll(fresh, 120_000);
    for (const found of cases) {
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
          const apart = differing(smooth, old, found.tolerance)
            // A gradient is not the same colour in the Pixi texture and on the canvas: only where
            // the shape is, or is not, counts there.
            .filter(
              ([x, y]) =>
                !found.name.includes('gradient') || alphaAt(smooth, x, y) !== alphaAt(old, x, y),
            )
            .filter(([x, y]) => {
              if (found.distance !== undefined) {
                const px = found.crop.x + (x + 0.5) / density;
                const py = found.crop.y + (y + 0.5) / density;
                return found.distance(px, py) * density > (found.margin ?? 1.5);
              }
              // For a shape whose edge is not worked out here: 2 px from every pixel on the hard edge.
              return edge.every(([ex, ey]) => Math.hypot(ex - x, ey - y) > 2);
            });
          expect(apart).toEqual([]);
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
