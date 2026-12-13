// End-to-end check of the edges of the masks of a style pack (a real renderer, the page of
// `packages/web/test/shape-edges-harness/`): a group cut to a rounded box (`clip` with a radius)
// over a rectangle larger than it, and a picture with rounded corners (the page's own picture, a
// smooth run of colours), are read back pixel by pixel next to the same frame drawn with every
// rounded mask a `Graphics` stencil, as it was drawn before, and
//
// - have pixels between the background and the content along the rounded edge, which the
//   stencil's hard edge never had;
// - leave every pixel farther than 1.5 px from the edge as it was: the content inside exactly as
//   the stencil let it through, and nothing outside;
// - cover the area of the box (the edge is smooth, not shifted or fattened);
// - draw the same pixels when the frame is drawn twice, after a frame that moved and resized
//   everything with every picture of a shape let go of (what a seek leaves), and through
//   `StillPack`.
//
// This runs at 1, 1.5 and 2 pixels to the pack's pixel, with radii that differ per corner, boxes
// between the pixels, and a group scaled up (its clip, and a picture in it). Besides,
//
// - the edge of a rounded clip over an opaque fill is the edge of the same rounded rectangle
//   drawn as a shape: the clip takes the coverage of a pixel once;
// - over an opaque backdrop, translucent content (one fill, and children that overlap) comes out
//   inside as the stencil let it through but for one more rounding of its colour (within one of
//   255), and what adds or multiplies, in a rounded clip or as a
//   picture with rounded corners, is still cut by the stencil and blends with the backdrop: the
//   same pixels as the hard-edged frame;
// - a group cut to a square box and a picture that only overflows its square box are left as
//   they were: hard-edged stencils.
//
// The hard-edged frame is the same tree with each rounded cut swapped for a stencil drawn from its
// node's box. Pictures of the old and the new edges, each enlarged, are kept in
// test-results/e2e/mask-edges (and in ORD_LOOK_SHOTS_DIR).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EdgePictures } from '../packages/web/test/shape-edges-harness/main.ts';
import {
  CROP,
  cornersDistance,
  decode,
  differing,
  drawCase,
  edgeSuites,
  partial,
  roundedRectDistance,
  thumbnail,
} from './edge-checks.ts';
import type { Case, Json, Pixels } from './edge-checks.ts';
import { openHarness } from './harness-page.ts';
import { planSliced } from '../packages/web/src/render/pack/shape-plan.ts';
import type { BoxShape } from '../packages/web/src/render/pack/shape-plan.ts';
import type { HarnessPage } from './harness-page.ts';

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('shape-edges-harness', 'window.__shapeEdges !== undefined');
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

/** A page that has drawn nothing yet (a 4K run fills the memory a page has for canvases). */
async function freshPage(): Promise<void> {
  await harness.page.reload();
  await harness.page.waitForFunction('window.__shapeEdges !== undefined');
}

const DENSITIES = [1, 1.5, 2];

/** A group at (`x`, `y`) cut to its box of `width`×`height` with `radius`, over a larger rectangle. */
function clipped(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number | number[],
  fill: string,
  more: Json = {},
): Json {
  return {
    type: 'group',
    x,
    y,
    width,
    height,
    clip: true,
    radius,
    ...more,
    children: [{ type: 'rect', x: -40, y: -40, width: width + 80, height: height + 80, fill }],
  };
}

/** The page's own picture at (`x`, `y`), `width`×`height`, with `radius` and `fit`. */
function picture(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fit: 'fill' | 'cover',
): Json {
  return { type: 'image', src: 'player.avatar', x, y, width, height, radius, fit };
}

/** The area of a rectangle with corners of these radii. */
const area = (width: number, height: number, radii: readonly number[]): number =>
  width * height - ((4 - Math.PI) / 4) * radii.reduce((sum, radius) => sum + radius * radius, 0);

const CORNERS = [0, 60, 12, 30] as const;

/** Drawn at every density, next to the frame with stencil masks. */
const ROUNDED: Omit<Case, 'densities' | 'old'>[] = [
  {
    name: 'group-clip',
    root: [clipped(40, 40, 300, 200, 40, '#ff6600')],
    crop: CROP(40, 40, 300, 200),
    distance: (x, y) => roundedRectDistance(x, y, 40, 40, 300, 200, 40),
    area: area(300, 200, [40, 40, 40, 40]),
    partly: 0.1,
  },
  {
    name: 'picture-rounded',
    root: [picture(400, 40, 200, 200, 50, 'fill')],
    crop: CROP(400, 40, 200, 200),
    distance: (x, y) => roundedRectDistance(x, y, 400, 40, 200, 200, 50),
    area: area(200, 200, [50, 50, 50, 50]),
    partly: 0.1,
    picture: true,
  },
  {
    name: 'group-clip-per-corner',
    root: [clipped(660, 40, 280, 200, [...CORNERS], '#33aaff')],
    crop: CROP(660, 40, 280, 200),
    distance: (x, y) => cornersDistance(x, y, 660, 40, 280, 200, CORNERS),
    area: area(280, 200, CORNERS),
    partly: 0.05,
  },
  {
    // Between the pixels of the output, in both directions.
    name: 'group-clip-between-pixels',
    root: [clipped(980.37, 40.63, 200.4, 160.3, 40, '#33cc66')],
    crop: CROP(980.37, 40.63, 200.4, 160.3),
    distance: (x, y) => roundedRectDistance(x, y, 980.37, 40.63, 200.4, 160.3, 40),
    area: area(200.4, 160.3, [40, 40, 40, 40]),
    partly: 0.1,
    margin: 2.5,
  },
  {
    // A group scaled up by 1.5: its clip is drawn finer, so that it is as smooth as at 1.
    name: 'scaled-group-clip',
    root: [clipped(60, 300, 200, 120, 30, '#aa55ff', { origin: [0, 0], scale: 1.5 })],
    crop: CROP(60, 300, 300, 180),
    distance: (x, y) => roundedRectDistance(x, y, 60, 300, 300, 180, 45),
    area: area(300, 180, [45, 45, 45, 45]),
    partly: 0.1,
  },
  {
    // A picture that overflows its box (the cover fit) and has rounded corners, between the pixels.
    name: 'picture-cover-between-pixels',
    root: [picture(420.5, 300.25, 160, 120, 24, 'cover')],
    crop: CROP(420.5, 300.25, 160, 120),
    distance: (x, y) => roundedRectDistance(x, y, 420.5, 300.25, 160, 120, 24),
    area: area(160, 120, [24, 24, 24, 24]),
    partly: 0.1,
    margin: 2.5,
    picture: true,
  },
  {
    // A round picture in a group scaled up by 1.5.
    name: 'picture-in-scaled-group',
    root: [
      {
        type: 'group',
        x: 640,
        y: 300,
        width: 100,
        height: 100,
        origin: [0, 0],
        scale: 1.5,
        children: [picture(0, 0, 100, 100, 50, 'fill')],
      },
    ],
    crop: CROP(640, 300, 150, 150),
    distance: (x, y) => Math.abs(Math.hypot(x - 715, y - 375) - 75),
    area: Math.PI * 75 * 75,
    partly: 0.4,
    picture: true,
  },
];

const CASES: Case[] = ROUNDED.map((found) => ({ ...found, densities: DENSITIES, old: 'masks' }));

const draw = (found: Case, density: number): Promise<EdgePictures> =>
  drawCase(harness.page, found, density, 'mask-edges');

edgeSuites(
  (density) => `the rounded masks of a style pack, ${density} pixel(s) to a pixel of the pack`,
  CASES,
  freshPage,
  draw,
);

describe('a square clip and a picture that only overflows its square box', () => {
  // Between the pixels, where a mask that took the coverage of a pixel would draw part of one.
  const found: Case = {
    name: 'square-masks',
    root: [
      clipped(40.5, 540.25, 200.5, 120.5, 0, '#ff6600'),
      picture(300.37, 540.63, 160.5, 120, 0, 'cover'),
    ],
    crop: { x: 30, y: 530, width: 450, height: 140 },
    partly: 0,
    picture: true,
    old: 'masks',
  };

  for (const density of DENSITIES) {
    describe(`${density} pixel(s) to a pixel of the pack`, () => {
      let pictures: EdgePictures;
      beforeAll(async () => {
        await freshPage();
        pictures = await draw(found, density);
      });

      it('is cut by the stencil as before: hard edges, the same pixels', () => {
        const smooth = decode(pictures.smooth);
        expect(partial(smooth)).toBe(0);
        expect(differing(smooth, decode(pictures.old))).toEqual([]);
        // Something is drawn: the group's rectangle and the picture.
        let solid = 0;
        for (let at = 3; at < smooth.rgba.length; at += 4) if (smooth.rgba[at] === 255) solid++;
        expect(solid).toBeGreaterThan(2 * 150 * 100 * density * density);
      });

      it('draws the same pixels again, after a seek and through StillPack', () => {
        expect(pictures.again.data === pictures.smooth.data).toBe(true);
        expect(pictures.seek.data === pictures.smooth.data).toBe(true);
        expect(pictures.still.data === pictures.smooth.data).toBe(true);
      });
    });
  }
});

describe('the edge of a rounded clip over an opaque fill', () => {
  // A clip lets through as much of a pixel as its picture covers, once: its edge over an opaque
  // rectangle is the edge of the same rounded rectangle drawn as a shape, which is the same
  // picture (white, of the same box at the same density) laid at the same place. A clip that took
  // the coverage twice (Pixi reads the red of a mask's picture by default, and the picture is
  // premultiplied) would be fainter along the edge, by up to 64 of 255. The boxes are small
  // enough for the shape to be drawn whole: a larger plain box is a stretched nine-slice, whose
  // edges between the pixels fall differently.
  const BOXES = [
    { name: 'on whole pixels', x: 40, y: 40, width: 61, height: 60, radius: [30, 30, 30, 30] },
    {
      name: 'between pixels',
      x: 340.37,
      y: 40.63,
      width: 61.4,
      height: 60.3,
      radius: [30, 30, 30, 30],
    },
    {
      name: 'per corner, on whole pixels',
      x: 640,
      y: 40,
      width: 33,
      height: 32,
      radius: [0, 16, 16, 16],
    },
    {
      name: 'per corner, between pixels',
      x: 740.5,
      y: 40.25,
      width: 33.5,
      height: 32.25,
      radius: [0, 16, 16, 16],
    },
  ] as const;
  const FILL = '#cc5522';
  const fill = { kind: 'colour', r: 0xcc, g: 0x55, b: 0x22, a: 1 } as const;
  // On whole pixels both read the picture at the middle of its texels: the same pixels. Between
  // the pixels each reads it between texels, by a route of its own (the clip through the quad of
  // its offscreen pass, the shape through its own quad), and the GPU's filtering of the two
  // coordinates differs in the last bits: an edge pixel's alpha differs by up to this much (seen
  // under SwiftShader), far less than a coverage taken twice.
  const BETWEEN = { 1: 2, 1.5: 3, 2: 4 } as Record<number, number>;

  for (const density of DENSITIES) {
    describe(`${density} pixel(s) to a pixel of the pack`, () => {
      beforeAll(freshPage, 120_000);
      for (const box of BOXES) {
        it(`is the edge of the rounded shape, ${box.name}`, async () => {
          const { name, ...geometry } = box;
          const radius = [...box.radius] as [number, number, number, number];
          // The shape is one whole picture (not a nine-slice) at this density.
          const shape: BoxShape = {
            kind: 'box',
            width: box.width,
            height: box.height,
            radius,
            fill,
            stroke: null,
            shadow: null,
          };
          expect(planSliced(shape, density)).toBeNull();
          const crop = CROP(box.x, box.y, box.width, box.height);
          const paint = async (root: Json[]) =>
            decode(
              await harness.page.evaluate((shot) => window.__shapeEdges!.paint(shot), {
                manifest: thumbnail(root),
                density,
                crop,
              }),
            );
          const clip = await paint([clipped(box.x, box.y, box.width, box.height, radius, FILL)]);
          const drawn = await paint([{ type: 'rect', ...geometry, radius, fill: FILL }]);
          // The edge is smooth in both, so that the comparison is of smooth edges.
          expect(partial(drawn)).toBeGreaterThan(20 * density);
          const most = name.includes('whole') ? 0 : BETWEEN[density]!;
          let alpha = 0;
          for (let at = 3; at < clip.rgba.length; at += 4) {
            alpha = Math.max(alpha, Math.abs(clip.rgba[at]! - drawn.rgba[at]!));
          }
          expect(alpha).toBeLessThanOrEqual(most);
          if (most === 0) expect(differing(clip, drawn)).toEqual([]);
        });
      }
    });
  }
});

/** The colour of the backdrop: an opaque rectangle under the whole crop, the first node of a pack. */
const BACKDROP = '#4060a0';
function overBackdrop(crop: Case['crop'], nodes: Json[]): Json[] {
  return [{ type: 'rect', ...crop, fill: BACKDROP }, ...nodes];
}

/** A case drawn over an opaque backdrop: its rounded edge, and what it must be. */
interface BackdropCase {
  readonly name: string;
  readonly root: Json[];
  readonly crop: Case['crop'];
  readonly distance: (x: number, y: number) => number;
  readonly radius: number;
  readonly picture?: boolean;
  /** Whether the mask stays a stencil (what is cut blends otherwise than normally). */
  readonly hard: boolean;
  /** The colour at a point inside, in the pack's pixels, when it is worked out. */
  readonly colourAt?: { x: number; y: number; rgb: readonly [number, number, number] };
}

const ADD_FILL = '#a08040';

/** A group cut to a rounded box at (`x`, `y`), over the backdrop, with `children`. */
function backdropClip(name: string, x: number, children: Json[], more: Partial<BackdropCase> = {}) {
  const crop = CROP(x, 40, 220, 160);
  return {
    name,
    root: overBackdrop(crop, [
      { type: 'group', x, y: 40, width: 220, height: 160, clip: true, radius: 36, children },
    ]),
    crop,
    distance: (px: number, py: number) => roundedRectDistance(px, py, x, 40, 220, 160, 36),
    radius: 36,
    hard: false,
    ...more,
  } satisfies BackdropCase;
}

/** A rectangle larger than the clip of `backdropClip`, filled with `fill`. */
const cover = (fill: string, more: Json = {}): Json => ({
  type: 'rect',
  x: -30,
  y: -30,
  width: 280,
  height: 220,
  fill,
  ...more,
});

/** The page's picture with rounded corners at (`x`, 260), over the backdrop, blended by `blend`. */
function backdropPicture(name: string, x: number, blend: string): BackdropCase {
  const crop = CROP(x, 260, 200, 200);
  return {
    name,
    root: overBackdrop(crop, [
      {
        type: 'image',
        src: 'player.avatar',
        x,
        y: 260,
        width: 200,
        height: 200,
        radius: 40,
        fit: 'cover',
        blend,
      },
    ]),
    crop,
    distance: (px, py) => roundedRectDistance(px, py, x, 260, 200, 200, 40),
    radius: 40,
    picture: true,
    hard: true,
  };
}

const BACKDROP_CASES: BackdropCase[] = [
  // Content that lets what lies behind it through is drawn into a picture of its own before it is
  // cut, and that picture is laid over the backdrop: inside, it must come out as the stencil let
  // it through, drawn straight over the backdrop (but for one more rounding, see below).
  backdropClip('translucent', 40, [cover('alpha(#3388ff, 0.5)')]),
  backdropClip('overlapping translucent children', 300, [
    cover('alpha(#ff3300, 0.6)', { width: 180 }),
    cover('alpha(#33cc66, 0.5)', { x: 80, width: 170 }),
    cover('alpha(#ffffff, 0.3)', { x: 40, y: 50, width: 140, height: 60 }),
  ]),
  // What blends otherwise than normally keeps the stencil: it is drawn straight over the
  // backdrop, as before (160 + 64, 128 + 96, 64 + 160; and 160 × 64 / 255, 128 × 96 / 255, …).
  backdropClip('a child that adds', 560, [cover(ADD_FILL, { blend: 'add' })], {
    hard: true,
    colourAt: { x: 670, y: 120, rgb: [224, 224, 224] },
  }),
  backdropClip('a child that multiplies', 820, [cover(ADD_FILL, { blend: 'multiply' })], {
    hard: true,
    colourAt: { x: 930, y: 120, rgb: [40, 48, 40] },
  }),
  backdropPicture('a picture that adds', 40, 'add'),
  backdropPicture('a picture that multiplies', 300, 'multiply'),
];

describe('rounded masks over an opaque backdrop', () => {
  for (const density of DENSITIES) {
    describe(`${density} pixel(s) to a pixel of the pack`, () => {
      beforeAll(freshPage, 120_000);
      for (const found of BACKDROP_CASES) {
        describe(found.name, () => {
          let pictures: EdgePictures;
          let smooth: Pixels;
          let old: Pixels;
          /** The pixels that differ from the stencil's, split by how far they are from the edge. */
          let near: [number, number][];
          let far: [number, number][];
          beforeAll(async () => {
            pictures = await drawCase(
              harness.page,
              {
                name: found.name.replaceAll(' ', '-'),
                root: found.root,
                crop: found.crop,
                partly: 0,
                old: 'masks',
                ...(found.picture ? { picture: true } : {}),
              },
              density,
              'mask-edges',
            );
            smooth = decode(pictures.smooth);
            old = decode(pictures.old);
            const apart = differing(smooth, old);
            const isFar = ([x, y]: [number, number]) =>
              found.distance(
                found.crop.x + (x + 0.5) / density,
                found.crop.y + (y + 0.5) / density,
              ) *
                density >
              1.5;
            far = apart.filter(isFar);
            near = apart.filter((pixel) => !isFar(pixel));
          });

          if (found.hard) {
            it('is cut by the stencil, as before: the same pixels as the hard-edged frame', () => {
              expect(near).toEqual([]);
              expect(far).toEqual([]);
            });
          } else {
            it('is smooth along the rounded edge', () => {
              expect(near.length).toBeGreaterThan(2 * Math.PI * found.radius * density * 0.25);
            });

            // Outside, the backdrop is all there is: the stencil's pixels exactly.
            const backdrop = [0x40, 0x60, 0xa0, 255];
            const isBackdrop = (pixels: Pixels, [x, y]: [number, number]): boolean => {
              const at = (y * pixels.width + x) * 4;
              return backdrop.every((value, channel) => pixels.rgba[at + channel] === value);
            };

            it('leaves every pixel outside, more than 1.5 px from the edge, as it was', () => {
              expect(far.filter((pixel) => isBackdrop(old, pixel))).toEqual([]);
            });

            // What is seen, not chosen: inside, the content is drawn into an 8-bit picture of its
            // own before it is cut and that picture is laid over the backdrop, so its premultiplied
            // colour is rounded once more than when it is drawn straight over the backdrop (as the
            // stencil has it). Every pixel inside more than 1.5 px from the edge differs from the
            // stencil's by at most one in a colour channel, and its alpha by none.
            it('leaves every pixel inside, more than 1.5 px from the edge, within one of the stencil’s (the offscreen pass rounds once more)', () => {
              const inside = far.filter((pixel) => !isBackdrop(old, pixel));
              let most = 0;
              let alphas = 0;
              for (const [x, y] of inside) {
                const at = (y * smooth.width + x) * 4;
                if (smooth.rgba[at + 3] !== old.rgba[at + 3]) alphas++;
                for (let channel = 0; channel < 3; channel++) {
                  const off = Math.abs(smooth.rgba[at + channel]! - old.rgba[at + channel]!);
                  most = Math.max(most, off);
                }
              }
              expect(alphas).toBe(0);
              expect(most).toBeLessThanOrEqual(1);
            });
          }

          it('is opaque everywhere (the backdrop is under all of it)', () => {
            let clear = 0;
            for (let at = 3; at < smooth.rgba.length; at += 4) if (smooth.rgba[at] !== 255) clear++;
            expect(clear).toBe(0);
          });

          it('blends with the backdrop inside', () => {
            if (found.colourAt === undefined) return;
            const at =
              (Math.floor((found.colourAt.y - found.crop.y) * density) * smooth.width +
                Math.floor((found.colourAt.x - found.crop.x) * density)) *
              4;
            const rgb = [...smooth.rgba.subarray(at, at + 3)];
            const off = rgb.map((channel, index) =>
              Math.abs(channel - found.colourAt!.rgb[index]!),
            );
            expect(Math.max(...off), `${rgb} for ${found.colourAt.rgb}`).toBeLessThanOrEqual(1);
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
});

describe('what a rounded cut is drawn with, whatever window draws it', () => {
  // The preview and the export draw in different windows, and Pixi sizes the pictures a filter
  // draws into first to the screens of the window (a pool shared by its renderers): the same
  // frame may be cut through pictures of other sizes. What the program that cuts reads must not
  // follow that size: a graphics card that samples between texels at a coarse fixed step turns a
  // difference in the last bits of the coordinates of the mask into an edge pixel that differs by
  // one or two (as Pixi's own alpha mask did on Windows). Boxes between the pixels, at a density
  // that is not whole, a clip and a picture with rounded corners.
  const root = [
    clipped(40.37, 40.63, 200.4, 160.3, 40, '#33cc66'),
    picture(320.5, 40.25, 160, 120, 24, 'cover'),
    clipped(560.2, 60.7, 120.3, 90.1, [0, 30, 12, 20], '#ff6600', { origin: [0, 0], scale: 1.3 }),
  ];
  for (const density of [1, 0.643, 1.5]) {
    it(`reads the same inputs through pictures of another size, ${density} pixel(s) to a pixel of the pack`, async () => {
      await freshPage();
      const { first, second } = await harness.page.evaluate(
        ([manifest, density]) =>
          window.__shapeEdges!.filterInputs({
            manifest: manifest as never,
            density: density as number,
            crop: { x: 0, y: 0, width: 1, height: 1 },
            picture: true,
          }),
        [thumbnail(root), density] as const,
      );
      // Every cut drew, through a picture of another size the second time.
      expect(first.inputs).toHaveLength(3);
      expect(second.inputs).toHaveLength(3);
      expect(second.pictures).not.toEqual(first.pictures);
      // Every input the program declares was found, so that each is compared.
      for (const line of first.inputs) expect(line).not.toContain('=?');
      expect(second.inputs).toEqual(first.inputs);
    });
  }
});
