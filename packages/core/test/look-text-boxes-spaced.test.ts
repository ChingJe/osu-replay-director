/**
 * The text box checks with the widest text a theme can ask for (letters spaced by 0.5 em, labels in
 * capitals) on each style in each theme a built-in layout preset draws it with: the cards, the
 * packs of the sets, the thumbnails and the standalone styles of the presets. With the two
 * measurers that do not know fonts the problems must be those of the usual list
 * (`look-text-boxes-allowed.ts`); with the measurer that knows the shipped fonts (in the fonts of
 * that theme) there must be none that the style does not have at the spacing it was made for,
 * with capitals too. The same with every combination of fonts is in the other
 * `look-text-boxes-spaced-*` tests.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { unlisted } from '../../../test-support/look-allowlist.ts';
import type { Checked } from '../../../test-support/look-allowlist.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import type { LookCase } from './look-cases.ts';
import { ALLOWED } from './look-text-boxes-allowed.ts';
import { designSpacingOf, presetCases, spacedTheme, widest } from './look-spacing.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const WIDEST = presetCases((theme) => widest(theme));

describe('the text boxes of the built-in styles with the widest letter spacing and capital labels', () => {
  it('cover every style in every theme the layout presets draw it with', () => {
    expect(WIDEST.length).toBeGreaterThan(1000);
    const showcase = WIDEST.filter((one) => one.pack === 'builtin:combo.box');
    expect(showcase.length).toBeGreaterThan(0);
    // The Arc cards are drawn with three themes: Stable+ and No HUD, Showcase, and Arc's own.
    const themes = new Set(
      WIDEST.filter((one) => one.pack === 'builtin:playerCard.arc').map(
        (one) => one.request.theme.baseId,
      ),
    );
    expect([...themes].sort()).toEqual(['arc', 'classic', 'director']);
  });

  it('have no overlap, overflow or squeeze that the usual list of known ones does not name (fixed and wide letters)', () => {
    const checked: Checked[] = WIDEST.flatMap((one) =>
      (
        [
          ['fixed-width', MEASURER],
          ['pessimistic', PESSIMISTIC_MEASURER],
        ] as const
      ).map(([measurer, measuring]) => ({
        pack: one.pack,
        where: one.where,
        tier: one.tier,
        measurer,
        report: checkTextBoxes(one.frame(measuring, one.moments[0]!), one.box),
      })),
    );
    expect(unlisted(checked, ALLOWED)).toEqual([]);
  });

  it('have no problem in the fonts of the theme that they do not have at the spacing they were made for', () => {
    const extra: string[] = [];
    const baseline = presetCases((theme, pack) => {
      const design = designSpacingOf(pack);
      return design === null ? widest(theme) : spacedTheme(theme, theme.fonts, design);
    });
    const key = (one: LookCase, rule: string, a: string, b: string | null): string =>
      `${one.pack} | ${one.request.theme.baseId} | ${one.where} | ${rule} | ${a} | ${b ?? ''}`;
    const problemsOf = (cases: LookCase[]): Set<string> => {
      const found = new Set<string>();
      for (const one of cases) {
        const measuring = fontMeasurer(one.request.theme.fonts);
        const report = checkTextBoxes(
          one.frame(measuring, one.moments[0]!),
          one.box,
          measuring,
          one.request.theme.fonts,
        );
        for (const v of report.violations) found.add(key(one, v.rule, v.a, v.b));
      }
      return found;
    };
    const base = problemsOf(baseline);
    for (const found of problemsOf(WIDEST)) if (!base.has(found)) extra.push(found);
    expect(extra).toEqual([]);
  });
});
