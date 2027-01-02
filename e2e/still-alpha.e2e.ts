// End-to-end check that a style pack's see-through colours are the same in its pictures (the
// thumbnails, the look checks, the style preview) as in a video: a real renderer, the page of
// `packages/web/test/still-alpha-harness/`. Cells of white, orange, blue and grey at alphas from
// 0.004 to 1 are drawn over nothing, read back each way a picture is made and put on a ground,
// and compared with the same cells drawn onto the ground by the renderer. The opaque pixels of
// text, a gradient and plates are read back as before, byte for byte.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AlphaColours, AlphaShot } from '../packages/web/test/still-alpha-harness/main.ts';
import { thumbnail } from './edge-checks.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('still-alpha-harness', 'window.__stillAlpha !== undefined');
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

const COLOURS = ['#ffffff', '#ff8800', '#3366cc', '#808080'];
const ALPHAS = [0.004, 0.008, 0.012, 0.02, 0.03, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1];
const CELL = 60;

const cells = COLOURS.flatMap((colour, row) =>
  ALPHAS.map((alpha, column) => ({ colour, alpha, x: 20 + column * CELL, y: 20 + row * CELL })),
);

const manifest = thumbnail(
  cells.map(({ colour, alpha, x, y }) => ({
    type: 'rect',
    x,
    y,
    width: 40,
    height: 40,
    fill: `alpha(${colour}, ${alpha})`,
  })),
);

const points = cells.map(({ x, y }) => ({ x: x + 20, y: y + 20 }));

/** The largest difference of a channel between `colours` and `direct`, and where it is. */
function largest(colours: AlphaColours['direct'], direct: AlphaColours['direct']) {
  let worst = { difference: 0, cell: '', got: [0, 0, 0, 0], want: [0, 0, 0, 0] };
  colours.forEach((colour, at) => {
    const want = direct[at]!;
    const difference = Math.max(...[0, 1, 2].map((c) => Math.abs(colour[c]! - want[c]!)));
    if (difference > worst.difference) {
      const { colour: name, alpha } = cells[at]!;
      worst = { difference, cell: `${name} at ${alpha}`, got: colour, want };
    }
  });
  return worst;
}

describe.each(['#000000', '#1b1d23', '#336699', '#ffffff'])('on %s', (ground) => {
  let drawn: AlphaColours;

  beforeAll(async () => {
    const shot: AlphaShot = { manifest, ground, points };
    drawn = await harness.page.evaluate((asked) => window.__stillAlpha!.draw(asked), shot);
    for (const way of ['extracted', 'still', 'look', 'whole'] as const) {
      const worst = largest(drawn[way], drawn.direct);
      console.log(`${ground} ${way}: ${JSON.stringify(worst)}`);
    }
    expect(harness.errors).toEqual([]);
  }, 120_000);

  it('draws a 50 % white in a picture as the video draws it', () => {
    const half = cells.findIndex(({ colour, alpha }) => colour === '#ffffff' && alpha === 0.5);
    for (const way of ['still', 'look', 'whole'] as const) {
      expect(drawn[way][half], way).toEqual(drawn.direct[half]);
    }
  });

  it('draws every see-through colour in a picture within 1 of the video', () => {
    for (const way of ['still', 'look', 'whole'] as const) {
      expect(largest(drawn[way], drawn.direct).difference, way).toBeLessThanOrEqual(1);
    }
  });
});

describe('the opaque pixels', () => {
  it('are read back as before, byte for byte', async () => {
    const opaque = thumbnail([
      {
        type: 'rect',
        x: 40,
        y: 40,
        width: 600,
        height: 300,
        radius: 24,
        fill: 'linear-gradient(135deg, #ff5577, #5577ff)',
        stroke: { width: 6, colour: '#ffffff', align: 'outside' },
      },
      { type: 'ellipse', x: 700, y: 40, width: 300, height: 300, fill: '#33aa66' },
      {
        type: 'text',
        text: 'Made Up 727',
        x: 80,
        y: 500,
        size: 72,
        weight: 700,
        colour: '#ffe080',
        align: 'left',
        valign: 'middle',
      },
      ...cells.map(({ colour, alpha, x, y }) => ({
        type: 'rect',
        x: x + 0.5,
        y: y + 400.5,
        width: 40,
        height: 40,
        radius: 8,
        fill: `alpha(${colour}, ${alpha})`,
      })),
    ]);
    const count = await harness.page.evaluate(
      (asked) => window.__stillAlpha!.opaque(asked),
      opaque,
    );
    console.log(`opaque pixels: ${JSON.stringify(count)}`);
    expect(count.opaque).toBeGreaterThan(200_000);
    expect(count).toEqual({ opaque: count.opaque, straight: 0, still: 0 });
  });
});
