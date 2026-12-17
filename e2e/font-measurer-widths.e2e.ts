// The measurer that knows the shipped fonts (`test-support/font-widths.ts`) gives the widths
// PixiJS measures in the renderer: this reads them from the page for the mod labels, a sentence
// and numbers, in every font at the weights the looks use and two sizes, and pins how far the
// measurer may be from them (above the real width: the measurer is wider; below: narrower). The
// plates of the mods row of a thumbnail drawn with each look, in the fonts the row is set in, are
// compared the same way.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lookCases } from '../packages/core/test/look-cases.ts';
import { thumbnailFrame, thumbnailInputs } from '../packages/core/test/thumbnail-pack-fixtures.ts';
import { WEBSITE_VALUES, played } from '../packages/core/test/thumbnail-states.ts';
import { THUMBNAIL_BY_LOOK } from '../packages/core/src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import { FONT_IDS } from '../packages/core/src/theme/theme.ts';
import type { FontId } from '../packages/core/src/theme/theme.ts';
import { fontMeasurer } from '../test-support/font-measurer.ts';
import { fontWidths } from '../test-support/font-widths.ts';
import { modPlates } from '../test-support/thumbnail-mod-plates.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

/** The sizes read, px: the mods row's own and a large one. */
const SIZES = [24, 100];
const WEIGHTS = [400, 700, 800];
const STRINGS = [
  'HD',
  'HDDTHR',
  'NFEZHTSD',
  'FLSOPFNCAP',
  'DT 1.5x',
  'Beatmap leaderboard Accuracy',
  '1234567890',
  'SSS FC #1 99.87%',
  'DT(1.37x)HRHD',
  'HT(0.75x)DT(1.37x)HR',
  'DT(1.37x)NCSO',
  '(1.37x)',
  'DT',
  'T(',
];

/**
 * The widest the measurer may be off a width of the renderer, as a share of it, for each font.
 * The measurer does not kern pairs (it is wider by them: "DT" is 3 % wider in Nunito) and the
 * renderer on Linux rounds the advance of a letter to whole pixels at a small size ("T(" at 24 px
 * is 3 % wider in Nunito, 5 % in Saira Semi Condensed, in which every letter is a hair under).
 */
const BOUND: Readonly<Record<FontId, number>> = {
  inter: 0.04,
  outfit: 0.03,
  nunito: 0.04,
  newsreader: 0.02,
  'saira-semi-condensed': 0.06,
  'jetbrains-mono': 0.03,
};

/**
 * What a string of fewer than eight characters may be off in addition, as a share of its width:
 * the renderer rounds the advance of each letter to whole pixels at a small size, and that differs
 * between platforms ("T(" at 24 px is 6.5 % off in Saira Semi Condensed on Windows, 5.1 % on Linux),
 * and one letter is a large share of two. A long string, which catches a regression, has none.
 */
const SHORT_MARGIN = 0.015;

/** The widest a string of eight letters or more may be off in any font (kerning and rounding even out over a long text). */
const LONG_BOUND = 0.03;

const THREE_MODS = ['DT(1.37x)HRHD', 'HT(0.75x)DT(1.37x)HR', 'DT(1.37x)NCSO'];
const SETS = LOOK_IDS.map((id) => THUMBNAIL_BY_LOOK[id]);

describe('the widths of the measurer that knows the fonts', () => {
  let harness: HarnessPage;

  beforeAll(async () => {
    harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('are the widths PixiJS measures in the renderer, within the bound of each font', async () => {
    const outside: string[] = [];
    let looked = 0;
    for (const font of FONT_IDS) {
      for (const weight of WEIGHTS) {
        for (const size of SIZES) {
          const real = await harness.page.evaluate(
            ([id, at, wanted, texts]) =>
              window.__lookChecks!.textWidths(id, at, wanted, false, texts),
            [font, size, weight, STRINGS] as const,
          );
          const known = fontWidths(font, weight, false, size);
          for (const [index, text] of STRINGS.entries()) {
            const measured = [...text].reduce((sum, c) => sum + known.advance(c) * size, 0);
            const error = measured / real[index]! - 1;
            looked += 1;
            const bound =
              text.length >= 8 ? Math.min(LONG_BOUND, BOUND[font]) : BOUND[font] + SHORT_MARGIN;
            if (Math.abs(error) > bound) {
              outside.push(
                `${font} ${weight} at ${size} px "${text}": ${measured.toFixed(1)} against ${real[index]!.toFixed(1)} (${(error * 100).toFixed(1)} %)`,
              );
            }
          }
        }
      }
    }
    expect(looked).toBe(FONT_IDS.length * WEIGHTS.length * SIZES.length * STRINGS.length);
    expect(outside).toEqual([]);
  });

  it('give the plates of three mods of a thumbnail the widths the renderer draws, in Nunito and Newsreader too', async () => {
    const off: string[] = [];
    let looked = 0;
    for (const font of [undefined, 'nunito', 'newsreader', 'inter'] as const) {
      const adapted = lookCases((theme) =>
        font === undefined ? theme : { ...theme, fonts: { ...theme.fonts, body: font } },
      );
      for (const found of adapted) {
        if (found.surface !== 'thumbnail' || found.where !== 'project, fc') continue;
        for (const mods of THREE_MODS) {
          const facts = played(0, 0, { ...WEBSITE_VALUES, mods });
          const request = {
            ...found.request,
            values: thumbnailInputs(facts, { avatar: true, background: true }),
          } as typeof found.request;
          const [moment] = await harness.page.evaluate(
            ([asked, options]) => window.__lookChecks!.run(asked, options),
            [request, { pictures: false }] as const,
          );
          const unit = modPlates(
            thumbnailFrame(
              SETS.find((set) => set.id === found.pack)!,
              {},
              facts,
              { avatar: true, background: true },
              {},
              fontMeasurer(found.request.theme.fonts),
              null,
              found.request.theme,
            ),
          );
          const real = moment!.modPlates;
          expect(unit.length, `${found.look} ${mods}`).toBe(real.length);
          for (const [at, plate] of real.entries()) {
            const width = plate[2] - plate[0];
            const measured = unit[at]![2] - unit[at]![0];
            looked += 1;
            if (Math.abs(measured / width - 1) > 0.03) {
              off.push(
                `${found.look} ${font ?? 'own'} ${mods} plate ${at}: ${measured.toFixed(1)} against ${width.toFixed(1)}`,
              );
            }
          }
        }
      }
    }
    expect(looked).toBeGreaterThanOrEqual(4 * 4 * 3 * 3);
    expect(off).toEqual([]);
  }, 600_000);
});
