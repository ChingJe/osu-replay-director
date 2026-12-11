/**
 * The standalone styles that read the theme's letter spacing, in each of the six built-in themes, with the letters spaced by 0.5 em and the labels in capitals, in each of the 21
 * combinations of fonts (the theme's own, each role in each shipped font, all three roles in one
 * font), measured with the real widths of the fonts: they have no problem that the same fonts have
 * not at the spacing the style was made for, capitals too (`look-text-boxes-spaced-allowed.ts` lists
 * the ones let pass, with the reasons). Widths only grow with the spacing, so 0.5 em covers every
 * spacing a theme can have. What is made smaller for the spacing is made no smaller than 0.5 (0.45 in a combination of fonts that is not the theme's own)
 * (a label as narrow as 0.45 of what it is at the spacing the style was made for is still read at
 * 10 px or more on a card) and says the same thing.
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
