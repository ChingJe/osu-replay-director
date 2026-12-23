// The measurer that knows the shipped fonts gives a text the ascent and the descent PixiJS gives
// it in the renderer (`test-support/font-ink.ts`): this reads them from PixiJS in the page, for
// each font, weight and slant, and fails when a font file or PixiJS moves them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FONT_IDS } from '../packages/core/src/theme/theme.ts';
import { FLAT_GLYPHS, OVERSHOOT } from '../test-support/frame-text-boxes.ts';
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

  it('draws every letter the glyph rule accepts between the baseline and the capital height', async () => {
    const accepted = [...'ABCDEFGHIKLMNOPRSTUVWXYZ0123456789 .:#%+-/x×'].filter(
      (character) => character !== ' ' && FLAT_GLYPHS.test(character),
    );
    const outside: string[] = [];
    let looked = 0;
    // Newsreader is held by its box, not by its glyphs (see `FLAT_GLYPHS`).
    const fonts = FONT_IDS.filter((font) => font !== 'newsreader');
    for (const font of fonts) {
      for (const italic of [false, true]) {
        for (const weight of [400, 800]) {
          const real = await harness.page.evaluate(
            ([id, size, wanted, slanted, characters]) =>
              window.__lookChecks!.glyphInk(id, size, wanted, slanted, characters),
            [font, SIZE, weight, italic, accepted] as const,
          );
          // The checker's range: the capital height and the overshoot, a share of the font box.
          const slack = real.box * OVERSHOOT;
          for (const { character, up, down } of real.ink) {
            looked += 1;
            if (up > real.capHeight + slack + 0.5 || down > slack + 0.5) {
              outside.push(
                `${font} ${weight}${italic ? ' italic' : ''} "${character}": up ${up.toFixed(1)} (capital ${real.capHeight.toFixed(1)}, slack ${slack.toFixed(1)}), down ${down.toFixed(1)}`,
              );
            }
          }
        }
      }
    }
    expect(looked).toBe(fonts.length * 4 * accepted.length);
    // The slash is left out of the rule because it leaves the range in most fonts.
    expect(FLAT_GLYPHS.test('/')).toBe(false);
    expect(outside).toEqual([]);
  });
});
