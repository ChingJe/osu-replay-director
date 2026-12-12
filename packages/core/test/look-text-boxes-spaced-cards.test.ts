/**
 * The cards of each look, in the theme of the look, drawn with the letters spaced by 0.5 em and the labels in capitals, in each of the 21
 * combinations of fonts (the theme's own, each role in each shipped font, all three roles in one
 * font) and measured with the real widths of the fonts. They have no problem that the same fonts
 * do not have at the spacing the style was made for, capitals too; the ones let pass are in
 * `look-text-boxes-spaced-allowed.ts`. What is made smaller for the spacing is no smaller than
 * 0.5 of its width at that spacing in the theme's own fonts and 0.45 in any combination (a label as narrow as 0.45 of its width at the spacing the card was made for is still 10 px or more on a card),
 * and says the same thing.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { FontId, FontRole } from '../src/theme/theme.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { OFFLINE, cardFrame } from './card-fixtures.ts';
import { lookCases } from './look-cases.ts';
import { SPACED_EXCEPTIONS } from './look-text-boxes-spaced-allowed.ts';
import { SPACING_READERS, designSpacingOf, extraAtWidest, unexcused } from './look-spacing.ts';

const LOOKS = ['arc', 'block', 'hairline', 'arcade'] as const;
const SURFACE = 'card';

describe('the cards at the widest letter spacing in every combination of fonts', () => {
  for (const look of LOOKS) {
    it(`have no problem the ${look} look does not have at the spacing it was made for`, () => {
      const found = extraAtWidest({
        filter: (one) =>
          one.surface === SURFACE && one.look === look && SPACING_READERS.has(one.pack),
        theme: null,
      });
      expect(unexcused(found.extra, SPACED_EXCEPTIONS)).toEqual([]);
      expect(found.fittedCount).toBeGreaterThan(0);
      expect(found.smallestOwn).toBeGreaterThanOrEqual(0.5);
      expect(found.smallestAny).toBeGreaterThanOrEqual(0.45);
      expect(found.changedText).toEqual([]);
    }, 300_000);
  }
});

/**
 * What a pack's texts say wrong in every state of the card (the extreme data among them) when the
 * roles of `fonts` are drawn in another font than the look's own, at the letter spacing the look
 * was made for, the labels in capitals or not; the problems that name `ids`, as `rule a | b`.
 */
function problemsWith(
  pack: string,
  fonts: Partial<Record<FontRole, FontId>>,
  capitals: boolean,
  ids: readonly string[],
): string[] {
  const cases = lookCases((own, id) => ({
    ...own,
    fonts: { ...own.fonts, ...fonts },
    text: {
      ...own.text,
      letterSpacing: designSpacingOf(id) ?? own.text.letterSpacing,
      uppercaseLabels: capitals,
    },
  })).filter((one) => one.pack === pack);
  expect(cases.length, pack).toBeGreaterThan(0);
  return cases.flatMap((one) => {
    const measuring = fontMeasurer(one.request.theme.fonts);
    const report = checkTextBoxes(
      one.frame(measuring, one.moments[0]!),
      one.box,
      measuring,
      one.request.theme.fonts,
    );
    // A name is never cut and is made as small as its room asks (the known squeeze of a name),
    // so what is looked for is a text that is cut, overlapped or out of its plate.
    return report.violations
      .filter((violation) => violation.rule !== 'squashed')
      .filter((violation) => ids.includes(violation.a) || ids.includes(violation.b ?? ''))
      .map((violation) => `${one.where}: ${violation.rule} ${violation.a} | ${violation.b ?? ''}`);
  });
}

describe('the cards in a font wider than the look was made for', () => {
  const NEWSREADER = { display: 'newsreader', body: 'newsreader', numbers: 'newsreader' } as const;

  it('keep the facts of the Arcade beatmap card whole with Inter or Newsreader for the numbers', () => {
    for (const numbers of ['inter', 'newsreader'] as const) {
      const ids = ['bpm', 'length', 'combo', 'favourites', 'plays', 'ranked'].flatMap((fact) =>
        [0, 1, 2].map((piece) => `facts-${fact}-${piece}`),
      );
      expect(problemsWith('builtin:beatmapCard.arcade', { numbers }, true, ids), numbers).toEqual(
        [],
      );
    }
  });

  for (const look of ['arc', 'block'] as const) {
    it(`leave the name of the ${look} player card without website data room beside its mods`, () => {
      expect(
        problemsWith(`builtin:playerCard.${look}`, NEWSREADER, false, ['off-name', 'mods-text']),
      ).toEqual([]);
    });
  }

  for (const look of ['arc', 'block'] as const) {
    it(`keep a name that fills its room clear of three wide mod chips on the ${look} card`, () => {
      const pack = CARD_MANIFESTS.find((entry) => entry.id === `builtin:playerCard.${look}`)!;
      const tokens = CARD_LOOKS.find((entry) => entry.id === look)!;
      const fonts = { display: 'newsreader', body: 'newsreader', numbers: 'newsreader' } as const;
      const theme = {
        ...tokens.theme,
        fonts,
        text: { ...tokens.theme.text, letterSpacing: tokens.fitSpacing, uppercaseLabels: false },
      };
      const data = {
        ...OFFLINE,
        player: { ...OFFLINE.player, name: 'W'.repeat(15) },
        play: { ...OFFLINE.play, mods: ['WW', 'MM', 'WM'].map((acronym) => ({ acronym })) },
      };
      const measuring = fontMeasurer(fonts);
      const frame = cardFrame(pack, data, {}, pack.scene!.settle!, theme, measuring);
      const report = checkTextBoxes(frame, { width: 1920, height: 1080 }, measuring, fonts);
      expect(
        report.violations
          .filter((violation) => violation.rule === 'same-row')
          .map((violation) => `${violation.a} | ${violation.b ?? ''}`),
      ).toEqual([]);
      expect(report.texts.some((box) => box.id === 'mods-text')).toBe(true);
    });
  }

  it('keep the country code of the Block player card clear of a seven-digit rank', () => {
    expect(
      problemsWith('builtin:playerCard.block', NEWSREADER, false, ['country-text', 'global-rank']),
    ).toEqual([]);
  });

  it('keep the title of the Block strain graph within the graph with capitals', () => {
    expect(
      problemsWith('builtin:strainGraph.block', NEWSREADER, true, ['title-skills', 'title-name']),
    ).toEqual([]);
  });
});
