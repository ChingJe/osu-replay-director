// The measurer that knows the shipped fonts gives a text the ascent and the descent PixiJS gives
// it in the renderer (`test-support/font-ink.ts`): this reads them from PixiJS in the page, for
// each font, weight and slant, and fails when a font file or PixiJS moves them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FONT_IDS } from '../packages/core/src/theme/theme.ts';
import { fontWidths } from '../test-support/font-widths.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

/** The size the boxes are read at, px. */
const SIZE = 200;
/**
 * The most the table may differ from the page, in sizes of the text: an italic text is slanted from
 * the table of the upright one (up to 0.015 of the size away) and a weight between two of the table
 * is interpolated. A text at a small size differs more: the canvas gives a glyph's extent in whole
 * pixels, so at 60 px the box can be a pixel (0.017 of the size) off either way.
 */
const TOLERANCE = 0.02;
/** The weights looked at: those the table has and two between them. */
const WEIGHTS = [100, 300, 400, 450, 600, 700, 850, 900];

describe('the ascent and descent of the measurer that knows the fonts', () => {
  let harness: HarnessPage;

  beforeAll(async () => {
    harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('are those PixiJS measures in the renderer, for every font, weight and slant', async () => {
    const wrong: string[] = [];
    let looked = 0;
    for (const font of FONT_IDS) {
      for (const italic of [false, true]) {
        for (const weight of WEIGHTS) {
          const real = await harness.page.evaluate(
            ([id, size, wanted, slanted]) =>
              window.__lookChecks!.fontBox(id, size, wanted, slanted),
            [font, SIZE, weight, italic] as const,
          );
          const known = fontWidths(font, weight, italic);
          looked += 1;
          for (const part of ['ascent', 'descent'] as const) {
            const off = Math.abs(known[part] - real[part] / SIZE);
            if (off > TOLERANCE) {
              wrong.push(
                `${font} ${weight}${italic ? ' italic' : ''} ${part}: ${known[part].toFixed(3)} against ${(real[part] / SIZE).toFixed(3)}`,
              );
            }
          }
        }
      }
    }
    expect(looked).toBe(FONT_IDS.length * 2 * WEIGHTS.length);
    expect(wrong).toEqual([]);
  });
});
