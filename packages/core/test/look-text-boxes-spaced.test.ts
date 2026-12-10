/**
 * The text box checks with the widest text a theme can ask for: each card and each pack of the
 * sets, in every state (the extreme data set among them), with the letters spaced by 0.5 em and
 * the labels in capitals. A pack drawn in its own theme is checked in `look-text-boxes.test.ts`;
 * here what a person can change the theme to is looked at, and the problems that come only with
 * such a theme are listed in `look-text-boxes-spaced-allowed.ts`.
 *
 * The widths of the fonts are not checked here: the measurers of the unit tests do not know fonts
 * (every letter is as wide in any of them), so the width of a font's own letters is looked at where
 * the renderer measures the real fonts.
 */
import { describe, expect, it } from 'vitest';
import { shapeProblems, staleEntries, unlisted } from '../../../test-support/look-allowlist.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { checkAll } from './look-checks.ts';
import { ALLOWED } from './look-text-boxes-allowed.ts';
import { ALLOWED_SPACED } from './look-text-boxes-spaced-allowed.ts';

/** The theme with the letters spaced as far as a theme can and the labels in capitals. */
function widest(theme: ComponentTheme): ComponentTheme {
  return { ...theme, text: { ...theme.text, letterSpacing: 0.5, uppercaseLabels: true } };
}

const CHECKED = checkAll(widest);

describe('the text boxes of the built-in styles in a theme with the widest letter spacing and capital labels', () => {
  it('are checked with both measurers and both tiers of states', () => {
    expect(CHECKED.length).toBeGreaterThan(500);
    for (const measurer of ['fixed-width', 'pessimistic'] as const) {
      for (const tier of ['ordinary', 'extreme'] as const) {
        expect(CHECKED.some((entry) => entry.measurer === measurer && entry.tier === tier)).toBe(
          true,
        );
      }
    }
  });

  it('have no overlap, overflow or squeeze that is not on a list of known ones', () => {
    expect(unlisted(CHECKED, [...ALLOWED, ...ALLOWED_SPACED])).toEqual([]);
  });

  it('leave no entry of the list of the spaced themes that does not match where it says it does', () => {
    expect(staleEntries(CHECKED, ALLOWED_SPACED, process.platform)).toEqual([]);
    expect(shapeProblems(ALLOWED_SPACED, ['fixed-width', 'pessimistic'])).toEqual([]);
  });
});
