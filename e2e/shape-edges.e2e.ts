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
// edges, each enlarged, are kept in `shape-edges` of ORD_LOOK_SHOTS_DIR when it is set.
import type { StylePackManifest } from '@ord/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EdgePictures } from '../packages/web/test/shape-edges-harness/main.ts';
import {
  KEEPS_PICTURES,
  CROP,
  decode,
  drawCase,
  edgeSuites,
  keepPicture,
  roundedRectDistance,
  segmentDistance,
  thumbnail,
} from './edge-checks.ts';
import type { Case, Json } from './edge-checks.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('shape-edges-harness', 'window.__shapeEdges !== undefined');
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

const draw = (found: Case, density: number): Promise<EdgePictures> =>
  drawCase(harness.page, found, density, 'shape-edges');

edgeSuites(
  (density) =>
    `the edges of the shapes of a style pack, ${density} pixel(s) to a pixel of the pack`,
  CASES,
  freshPage,
  draw,
);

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
      comparison: KEEPS_PICTURES,
    });
    await keepPicture(pictures.comparison, 'shape-edges', `${name}-${density}x`);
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
