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

const SURFACE = 'hud';

describe('the packs of the sets at the widest letter spacing in every combination of fonts', () => {
  for (const look of LOOK_IDS) {
    it(`have no problem the ${look} look does not have at the spacing it was made for`, () => {
      const found = extraAtWidest({
        filter: (one) =>
          one.surface === SURFACE && one.look === look && SPACING_READERS.has(one.pack),
        theme: null,
      });
      expect(unexcused(found.extra, SPACED_EXCEPTIONS)).toEqual([]);
      // The Arc and Visor sets have no label that runs into anything at 0.5 em, so they make
      // none smaller (Visor's labels are short, in a face whose capitals are narrow).
      expect(found.fittedCount > 0).toBe(look !== 'arc' && look !== 'visor');
      expect(found.smallestOwn).toBeGreaterThanOrEqual(0.5);
      expect(found.smallestAny).toBeGreaterThanOrEqual(0.45);
      expect(found.changedText).toEqual([]);
    }, 300_000);
  }
});
