// The grade of the results card in the Facet look is a diamond: a picture in a square turned on its
// corner. The four corners of the square that bounds the frame show the card's background and the
// middle of each side's inner edge shows the beatmap's picture; Block's square frame fills the
// corners, which shows that the check can tell the two apart.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CardShot } from '../packages/web/test/card-shot-harness/main.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

/** The frame's centre in the card, and the half side of the square that bounds the diamond. */
const CENTRE = { x: 1150, y: 600 };
const HALF = 278;

/** The picture of the beatmap: one flat colour, so that any pixel of it reads the same. */
const PICTURE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="#d03a2a"/></svg>',
)}`;

let harness: HarnessPage;
let page: Page;

beforeAll(async () => {
  harness = await openHarness('card-shot-harness', 'window.__cardShots !== undefined');
  page = harness.page;
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

/** The colour of the pixel at (`x`, `y`) of the card drawn as `look`, after its grade frame has appeared. */
async function pixels(
  look: string,
  points: readonly { x: number; y: number }[],
): Promise<string[]> {
  const shot: CardShot = {
    pack: `builtin:results.${look}`,
    variant: 'online',
    preset: `builtin:${look}`,
    sceneTime: 2400,
    duration: 7000,
    width: 1920,
    height: 1080,
    pictures: { background: PICTURE, avatar: PICTURE },
  };
  return page.evaluate(
    async ({ given, at }) => {
      const url = await window.__cardShots!.draw(given);
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return at.map(({ x, y }) => Array.from(context.getImageData(x, y, 1, 1).data).join(','));
    },
    { given: shot, at: points },
  );
}

describe('the grade frame of the Facet results card', () => {
  const corners = [
    { x: CENTRE.x - HALF + 4, y: CENTRE.y - HALF + 4 },
    { x: CENTRE.x + HALF - 4, y: CENTRE.y - HALF + 4 },
    { x: CENTRE.x - HALF + 4, y: CENTRE.y + HALF - 4 },
    { x: CENTRE.x + HALF - 4, y: CENTRE.y + HALF - 4 },
  ];
  /** Just inside the top point of the diamond, clear of the letter in its middle. */
  const picture = { x: CENTRE.x, y: CENTRE.y - 220 };
  /** A place of the card's background beside the bounding square. */
  const background = { x: CENTRE.x - HALF - 24, y: CENTRE.y - HALF + 4 };

  it('shows the background in the four corners of its bounding square and the picture inside', async () => {
    const [back, ...rest] = await pixels('facet', [background, ...corners, picture]);
    const [a, b, c, d, inside] = rest;
    expect([a, b, c, d]).toEqual([back, back, back, back]);
    // The picture is lit under a cover half as dark; the background is the same picture dimmed far more.
    const red = (colour: string | undefined): number => Number(colour!.split(',')[0]);
    expect(red(inside)).toBeGreaterThan(red(back) + 30);
  });

  it('is told apart from the square frame of Block, which fills the corners', async () => {
    const [back, corner] = await pixels('block', [background, corners[0]!]);
    expect(corner).not.toBe(back);
  });
});
