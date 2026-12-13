// End-to-end check of the edges of the rectangles with square corners of a style pack, and of the
// borders of its pictures (a real renderer, the page of `packages/web/test/shape-edges-harness/`).
// The renderer draws without antialiasing, so a box whose size is a part of a device pixel off a
// whole number is cut by the pixel centres: a rule 1 pixel of the pack thick at 720p is two thirds
// of a device pixel, and shows as a whole pixel or not at all, by where it falls. Such a box is
// drawn as a smooth picture, as a rounded one is; one whose size is whole is drawn as before.
//
// - Three horizontal and three vertical rules 1 pixel of the pack thick, at places between the
//   pixels, all show at 720p (two thirds of a device pixel to a pixel of the pack), as at 1080p
//   and at 1.5: each covers about its area, which the old hard-edged frame did not at 720p.
// - Rectangles and the borders of pictures with square corners, on whole pixels, are the same
//   pixels as the Graphics drew them before, at 720p, 1080p, 1.5 and 4K.
// - The border of a picture with rounded corners is smooth, and is the edge of the same rounded
//   box drawn as a shape (within what the edges of the masks are held to in `mask-edges.e2e.ts`).
// - Every frame draws the same pixels when drawn twice, after a frame that moved and resized
//   everything with every picture of a shape let go of (what a seek leaves), and through
//   `StillPack`.
//
// Pictures of the old and the new edges, each enlarged, are kept in test-results/e2e/rect-edges
// (and in ORD_LOOK_SHOTS_DIR).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EdgePictures } from '../packages/web/test/shape-edges-harness/main.ts';
import { decode, differing, drawCase, partial, thumbnail } from './edge-checks.ts';
import type { Case, Json, Pixels } from './edge-checks.ts';
import { openHarness } from './harness-page.ts';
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

const FOLDER = 'rect-edges';

/** The draws of a case are the same pixels each time: again, after a seek, and through StillPack. */
function expectSameAgain(pictures: () => EdgePictures): void {
  it('draws the same pixels again, after a seek and through StillPack', () => {
    const drawn = pictures();
    expect(drawn.again.data === drawn.smooth.data).toBe(true);
    expect(drawn.seek.data === drawn.smooth.data).toBe(true);
    expect(drawn.still.data === drawn.smooth.data).toBe(true);
  });
}

/** The alpha of `pixels`, summed over the box of the pack's pixels `box` (`crop` is where they start). */
function coverage(
  pixels: Pixels,
  density: number,
  crop: Case['crop'],
  box: { x0: number; y0: number; x1: number; y1: number },
): { sum: number; most: number } {
  let sum = 0;
  let most = 0;
  for (let y = 0; y < pixels.height; y++) {
    const py = crop.y + (y + 0.5) / density;
    if (py < box.y0 || py > box.y1) continue;
    for (let x = 0; x < pixels.width; x++) {
      const px = crop.x + (x + 0.5) / density;
      if (px < box.x0 || px > box.x1) continue;
      const alpha = pixels.rgba[(y * pixels.width + x) * 4 + 3]!;
      sum += alpha / 255;
      most = Math.max(most, alpha);
    }
  }
  return { sum, most };
}

// Rules 1 pixel of the pack thick, each a part of a pixel further from the pixel grid. The crop
// starts and ends on whole device pixels at every density drawn.
const RULE_FILL = '#e0e0f0';
const HORIZONTAL = [100.2, 130.5, 160.8].map((y) => ({ x: 99, y, width: 400, height: 1 }));
const VERTICAL = [540.25, 570.5, 600.75].map((x) => ({ x, y: 90, width: 1, height: 100 }));
const RULES = [...HORIZONTAL, ...VERTICAL];
const RULE_CASE: Case = {
  name: 'rules',
  root: RULES.map((rule) => ({ type: 'rect', ...rule, fill: RULE_FILL })),
  crop: { x: 90, y: 84, width: 600, height: 120 },
  partly: 0,
  old: 'shapes',
};

describe('rules 1 pixel of the pack thick', () => {
  for (const density of [2 / 3, 1, 1.5]) {
    const name = density === 2 / 3 ? '720p' : `${density} pixel(s) to a pixel of the pack`;
    describe(name, () => {
      let pictures: EdgePictures;
      let smooth: Pixels;
      let old: Pixels;
      beforeAll(async () => {
        await freshPage();
        pictures = await drawCase(harness.page, RULE_CASE, density, FOLDER);
        smooth = decode(pictures.smooth);
        old = decode(pictures.old);
      }, 120_000);

      /** What a rule covers, with 4 pixels of the pack round it (the rules are farther apart). */
      const around = (rule: (typeof RULES)[number]) => ({
        x0: rule.x - 4,
        y0: rule.y - 4,
        x1: rule.x + rule.width + 4,
        y1: rule.y + rule.height + 4,
      });

      it('shows every rule, each covering about its area', () => {
        const found = RULES.map((rule) => {
          const { sum, most } = coverage(smooth, density, RULE_CASE.crop, around(rule));
          return { rule, area: sum / (density * density) / (rule.width * rule.height), most };
        });
        for (const { rule, area, most } of found) {
          expect(most, `the rule at ${rule.x}, ${rule.y} shows`).toBeGreaterThan(60);
          expect(
            Math.abs(area - 1),
            `the rule at ${rule.x}, ${rule.y} covers its area`,
          ).toBeLessThan(0.03);
        }
      });

      if (density === 2 / 3) {
        it('is smooth where the hard-edged frame lost a rule', () => {
          // What the old frame shows: a rule two thirds of a pixel thick that misses every pixel
          // centre is not drawn at all.
          const lost = RULES.filter(
            (rule) => coverage(old, density, RULE_CASE.crop, around(rule)).most === 0,
          );
          expect(lost.length).toBeGreaterThan(0);
          expect(partial(smooth)).toBeGreaterThan(400 * density);
        });
      } else if (density === 1) {
        it('is drawn as before where the rules are whole device pixels thick', () => {
          expect(differing(smooth, old)).toEqual([]);
          expect(partial(smooth)).toBe(0);
        });
      }

      expectSameAgain(() => pictures);
    });
  }
});

// Every position, size and line is a multiple of 6 pixels of the pack: a whole number of device
// pixels at 2/3, 1, 1.5 and 2.
const STROKE = '#2266ff';
const SQUARE_RECTS: Case = {
  name: 'square-rects',
  root: [
    { type: 'rect', x: 36, y: 36, width: 204, height: 120, fill: '#ff6600' },
    {
      type: 'rect',
      x: 276,
      y: 36,
      width: 204,
      height: 120,
      fill: '#33cc66',
      stroke: { width: 6, colour: STROKE },
    },
    {
      type: 'rect',
      x: 534,
      y: 36,
      width: 204,
      height: 120,
      stroke: { width: 12, colour: STROKE, align: 'center' },
    },
    {
      type: 'rect',
      x: 786,
      y: 36,
      width: 204,
      height: 120,
      fill: 'alpha(#aa55ff, 0.5)',
      stroke: { width: 6, colour: STROKE, align: 'outside' },
    },
  ],
  crop: { x: 24, y: 24, width: 984, height: 144 },
  partly: 0,
  old: 'shapes',
};

const SQUARE_BORDERS: Case = {
  name: 'square-borders',
  root: [
    {
      type: 'image',
      src: 'player.avatar',
      x: 36,
      y: 36,
      width: 204,
      height: 120,
      fit: 'fill',
      stroke: { width: 6, colour: STROKE },
    },
    {
      type: 'image',
      src: 'player.avatar',
      x: 276,
      y: 36,
      width: 204,
      height: 120,
      fit: 'cover',
      stroke: { width: 12, colour: STROKE, align: 'center' },
    },
  ],
  crop: { x: 24, y: 24, width: 480, height: 144 },
  partly: 0,
  picture: true,
  old: 'borders',
};

describe('rectangles and borders with square corners on whole pixels', () => {
  for (const density of [2 / 3, 1, 1.5, 2]) {
    const name = density === 2 / 3 ? '720p' : `${density} pixel(s) to a pixel of the pack`;
    for (const found of [SQUARE_RECTS, SQUARE_BORDERS]) {
      describe(`${found.name}, ${name}`, () => {
        let pictures: EdgePictures;
        beforeAll(async () => {
          await freshPage();
          pictures = await drawCase(harness.page, found, density, FOLDER);
        }, 120_000);

        it('is the same pixels as the Graphics drew them', () => {
          const smooth = decode(pictures.smooth);
          expect(differing(smooth, decode(pictures.old))).toEqual([]);
          // Something is drawn, with hard edges.
          let solid = 0;
          for (let at = 3; at < smooth.rgba.length; at += 4) if (smooth.rgba[at] === 255) solid++;
          expect(solid).toBeGreaterThan(150 * 100 * density * density);
        });

        expectSameAgain(() => pictures);
      });
    }
  }
});

describe('the border of a picture with rounded corners', () => {
  const BOXES = [
    { name: 'on whole pixels', x: 40, y: 40, width: 200, height: 160, radius: 40, line: 4 },
    {
      name: 'between pixels',
      x: 300.37,
      y: 40.63,
      width: 160.5,
      height: 120.25,
      radius: 24,
      line: 3,
    },
  ] as const;
  // As for the edge of a rounded clip (`mask-edges.e2e.ts`): on whole pixels both read their
  // pictures at the middle of the texels; between the pixels the GPU's filtering may differ in the
  // last bits.
  const BETWEEN = { 1: 2, 1.5: 3, 2: 4 } as Record<number, number>;
  const LINE = '#ffcc00';

  for (const density of [1, 1.5, 2]) {
    describe(`${density} pixel(s) to a pixel of the pack`, () => {
      beforeAll(freshPage, 120_000);
      for (const box of BOXES) {
        describe(box.name, () => {
          const { name, line, ...geometry } = box;
          const crop = {
            x: Math.floor(box.x - 10),
            y: Math.floor(box.y - 10),
            width: Math.ceil(box.width + 20),
            height: Math.ceil(box.height + 20),
          };
          const stroke = { width: line, colour: LINE };
          const bordered: Json = {
            type: 'image',
            src: 'player.avatar',
            ...geometry,
            fit: 'cover',
            stroke,
          };
          let pictures: EdgePictures;
          beforeAll(async () => {
            pictures = await drawCase(
              harness.page,
              {
                name: `rounded-border-${name.replaceAll(' ', '-')}`,
                root: [bordered],
                crop,
                partly: 0,
                picture: true,
                old: 'borders',
              },
              density,
              FOLDER,
            );
          });

          const paint = async (root: Json[]): Promise<Pixels> =>
            decode(
              await harness.page.evaluate((shot) => window.__shapeEdges!.paint(shot), {
                manifest: thumbnail(root),
                density,
                crop,
                picture: true,
              }),
            );

          it('is smooth: its edge is not the hard edge of the Graphics', async () => {
            const smooth = decode(pictures.smooth);
            const old = decode(pictures.old);
            expect(differing(smooth, old).length).toBeGreaterThan(20 * density);
            // Drawn alone, the border has pixels partly covered along both its edges.
            const alone = await paint([
              { type: 'rect', ...geometry, stroke: { width: line, colour: LINE } },
            ]);
            expect(partial(alone)).toBeGreaterThan(2 * Math.PI * box.radius * density);
          });

          it('is the edge of the same rounded box drawn as a shape, over the picture', async () => {
            const asShape = await paint([
              { type: 'image', src: 'player.avatar', ...geometry, fit: 'cover' },
              { type: 'rect', ...geometry, stroke },
            ]);
            const smooth = decode(pictures.smooth);
            const most = name.includes('whole') ? 0 : BETWEEN[density]!;
            expect(differing(smooth, asShape, most)).toEqual([]);
          });

          expectSameAgain(() => pictures);
        });
      }
    });
  }
});
