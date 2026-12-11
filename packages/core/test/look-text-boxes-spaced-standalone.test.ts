/**
 * The standalone styles that read the theme's spacing, in each built-in theme, drawn with the letters spaced by 0.5 em and the labels in capitals, in each of the 21
 * combinations of fonts (the theme's own, each role in each shipped font, all three roles in one
 * font) and measured with the real widths of the fonts. They have no problem that the same fonts
 * do not have at the spacing the style was made for, capitals too; the ones let pass are in
 * `look-text-boxes-spaced-allowed.ts`. What is made smaller for the spacing is no smaller than
 * 0.5 of its width at that spacing in the theme's own fonts and 0.45 in any combination (a label of 11 to 13 px may get as small as 5 to 6 px),
 * and says the same thing.
 */
import { describe, expect, it } from 'vitest';
import { SPACED_EXCEPTIONS } from './look-text-boxes-spaced-allowed.ts';
import { THEMES, extraAtWidest, unexcused } from './look-spacing.ts';
import { spacedStandalonePacks } from './set-pack-states.ts';

const STANDALONE = new Set(spacedStandalonePacks().map(({ manifest }) => manifest.id));

describe('the standalone styles at the widest letter spacing in every combination of fonts', () => {
  for (const [id, theme] of THEMES) {
    it(`have no problem in the ${id} theme that they do not have at the spacing they were made for`, () => {
      const found = extraAtWidest({ filter: (one) => STANDALONE.has(one.pack), theme });
      expect(unexcused(found.extra, SPACED_EXCEPTIONS)).toEqual([]);
      expect(found.fittedCount).toBeGreaterThan(0);
      expect(found.smallestOwn).toBeGreaterThanOrEqual(0.5);
      expect(found.smallestAny).toBeGreaterThanOrEqual(0.45);
      expect(found.changedText).toEqual([]);
    }, 300_000);
  }
});
