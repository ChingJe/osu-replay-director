/**
 * The text box checks with every shipped font and the widest text a theme can ask for: each card
 * and each pack of the sets, in every state (the extreme data set among them), with all three font
 * roles of the theme set to each of the five shipped fonts, a letter spacing of 0.5 em and capital
 * labels. A pack drawn in its own theme is checked in `look-text-boxes.test.ts`; here what a person
 * can change the theme to is looked at, and the problems that come only with such a theme are
 * listed in `look-text-boxes-fonts-allowed.ts`.
 *
 * The measurers of the unit tests do not know fonts (every letter is as wide in any of them, and
 * the wide one is wider than any shipped font's letters), so the fonts change what the check sees
 * through the spacing and the capitals only; the real fonts are measured by the renderer's checks.
 */
import { describe, expect, it } from 'vitest';
import { shapeProblems, staleEntries, unlisted } from '../../../test-support/look-allowlist.ts';
import { FONT_IDS } from '../src/theme/theme.ts';
import type { ComponentTheme, FontId } from '../src/theme/theme.ts';
import { checkAll } from './look-checks.ts';
import { ALLOWED } from './look-text-boxes-allowed.ts';
import { ALLOWED_WITH_OTHER_THEMES } from './look-text-boxes-fonts-allowed.ts';

/** The theme with every font role `font`, the letters spaced as far as a theme can and the labels in capitals. */
function widest(font: FontId): (theme: ComponentTheme) => ComponentTheme {
  return (theme) => ({
    ...theme,
    fonts: { display: font, body: font, numbers: font },
    text: { ...theme.text, letterSpacing: 0.5, uppercaseLabels: true },
  });
}

const CHECKED = FONT_IDS.flatMap((font) =>
  checkAll(widest(font)).map((entry) => ({ ...entry, where: `${font} · ${entry.where}` })),
);

describe('the text boxes of the built-in styles in the other fonts of a theme', () => {
  it('are checked for every font, with both measurers and both tiers of states', () => {
    for (const font of FONT_IDS) {
      expect(
        CHECKED.filter((entry) => entry.where.startsWith(`${font} · `)).length,
        font,
      ).toBeGreaterThan(500);
    }
    for (const measurer of ['fixed-width', 'pessimistic'] as const) {
      for (const tier of ['ordinary', 'extreme'] as const) {
        expect(CHECKED.some((entry) => entry.measurer === measurer && entry.tier === tier)).toBe(
          true,
        );
      }
    }
  });

  it('have no overlap, overflow or squeeze that is not on a list of known ones', () => {
    expect(unlisted(CHECKED, [...ALLOWED, ...ALLOWED_WITH_OTHER_THEMES])).toEqual([]);
  });

  it('leave no entry of the list of the other themes that does not match where it says it does', () => {
    expect(staleEntries(CHECKED, ALLOWED_WITH_OTHER_THEMES, process.platform)).toEqual([]);
    expect(shapeProblems(ALLOWED_WITH_OTHER_THEMES, ['fixed-width', 'pessimistic'])).toEqual([]);
  });
});
