/**
 * The packs of the sets of each look, in the theme of the look, drawn with the letters spaced by 0.5 em and the labels in capitals, in each of the 21
 * combinations of fonts (the theme's own, each role in each shipped font, all three roles in one
 * font) and measured with the real widths of the fonts. They have no problem that the same fonts
 * do not have at the spacing the style was made for, capitals too; the ones let pass are in
 * `look-text-boxes-spaced-allowed.ts`. What is made smaller for the spacing is no smaller than
 * 0.5 of its width at that spacing in the theme's own fonts and 0.45 in any combination (a label of 10 to 14 px may get as small as 6 to 7 px),
 * and says the same thing.
 */
import { describe, expect, it } from 'vitest';
import { SPACED_EXCEPTIONS } from './look-text-boxes-spaced-allowed.ts';
import { SPACING_READERS, extraAtWidest, unexcused } from './look-spacing.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';

const SURFACE = 'hud';

/**
 * Whether a look's labels are made smaller at 0.5 em of letter spacing. Arc has no label that runs
 * into anything at that spacing. Visor's labels are short, and a capital of JetBrains Mono is
 * 0.6 em wide like every other glyph of it, so they keep their room.
 */
const MAKES_LABELS_SMALLER: Readonly<Record<LookId, boolean>> = {
  arc: false,
  block: true,
  hairline: true,
  arcade: true,
  riso: true,
  visor: false,
  facet: true,
};

describe('the packs of the sets at the widest letter spacing in every combination of fonts', () => {
  // That its texts do not squeeze is checked in set-arc-histogram.test.ts: squeezing is not made-smaller here.
  it('has Arc’s histogram among the styles that read the theme’s letter spacing, so the cases below draw it', () => {
    expect(SPACING_READERS.has('builtin:hitError.arc-histogram')).toBe(true);
  });

  for (const look of LOOK_IDS) {
    it(`have no problem the ${look} look does not have at the spacing it was made for`, () => {
      const found = extraAtWidest({
        filter: (one) =>
          one.surface === SURFACE && one.look === look && SPACING_READERS.has(one.pack),
        theme: null,
      });
      expect(unexcused(found.extra, SPACED_EXCEPTIONS)).toEqual([]);
      expect(found.fittedCount > 0).toBe(MAKES_LABELS_SMALLER[look]);
      expect(found.smallestOwn).toBeGreaterThanOrEqual(0.5);
      expect(found.smallestAny).toBeGreaterThanOrEqual(0.45);
      expect(found.changedText).toEqual([]);
    }, 300_000);
  }
});
