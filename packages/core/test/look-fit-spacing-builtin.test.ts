/**
 * What the built-in styles say about the letter spacing they were made for: the spacing is the
 * widest of the themes the built-in layout presets draw the style with; the styles checked at the
 * widest spacing are those that read the theme's letter spacing; the badges label of the player
 * card stays clear of the badge pictures.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { boxesOfIds } from '../../../test-support/frame-node-boxes.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { cardText } from '../src/style-packs/builtin/cards/parts/common.ts';
import type { PartContext } from '../src/style-packs/builtin/cards/parts/common.ts';
import { ARC_CARD_TOKENS } from '../src/style-packs/builtin/cards/looks/arc.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { lookCases } from './look-cases.ts';
import type { Fonts } from './look-spacing.ts';
import {
  SPACING_READERS,
  fittingNodes,
  THEMES,
  designSpacingOf,
  presetThemes,
  spacedTheme,
} from './look-spacing.ts';
import { readsThemeSpacing, spacedStandalonePacks } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEME_IDS } from '../src/theme/theme.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';
import { PAIR_CARD_LOOKS, VERTICAL_LOOKS } from './vertical-fixtures.ts';

const FITTING = BUILTIN_PACKS.map((pack) => pack.manifest).filter(
  (manifest) => fittingNodes(manifest.root).length > 0,
);

/** How many packs of each look (and standalone ones) write a fitSpacing, and how many packs of the sets read the theme's letter spacing. */
const FITTING_BY_LOOK: Record<LookId | 'standalone', number> = {
  // With the vertical results card and the vertical counts, and the vertical hit error of Riso.
  arc: 5,
  block: 9,
  hairline: 10,
  arcade: 7,
  riso: 8,
  visor: 6,
  facet: 6,
  standalone: 7,
};
/** The results card; the beatmap card for vertical videos has no spaced label. */
const VERTICAL_CARDS = VERTICAL_LOOKS.length;
const RESULTS_OF_TWO = 2 * PAIR_CARD_LOOKS.length;
const SETS_BY_LOOK: Record<LookId, number> = {
  // With its optional Rank chase, Combo track, Histogram and Difficulty badge, the vertical combo
  // and pp of the looks that have them, the vertical counts and hit error, and what some looks
  // draw again for vertical videos.
  arc: 11,
  block: 13,
  hairline: 19,
  arcade: 9,
  riso: 14,
  visor: 19,
  facet: 14,
};

/** The spacing of the texts that write a share of the theme's (the score line of the rows). */
const TIGHTER: Record<string, readonly string[]> = {
  'builtin:leaderboard.hairline': ['0.08em'],
  'builtin:leaderboard.hairline-chase': ['0.08em'],
};

/** `counts` of the packs `ids`, by the look each belongs to (`standalone` for none). */
function perLook(ids: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const id of ids) {
    const look = lookOfPack(id) ?? 'standalone';
    counts[look] = (counts[look] ?? 0) + 1;
  }
  return counts;
}

describe('the letter spacing the built-in styles were made for', () => {
  it('is written by the styles of each look, all of which read the theme and have a spacing to be made for', () => {
    expect(perLook(FITTING.map((manifest) => manifest.id))).toEqual(FITTING_BY_LOOK);
    for (const manifest of FITTING) {
      expect(readsThemeSpacing(manifest), manifest.id).toBe(true);
      expect(designSpacingOf(manifest.id), manifest.id).not.toBeNull();
    }
  });

  it('is what each style writes in its fitSpacing, in em', () => {
    for (const manifest of FITTING) {
      expect(
        [...new Set(fittingNodes(manifest.root).map((node) => node.fitSpacing))],
        manifest.id,
      ).toEqual([...(TIGHTER[manifest.id] ?? []), `${designSpacingOf(manifest.id)}em`]);
    }
  });

  it('is the widest of the themes the layout presets draw the style with', () => {
    const drawn = presetThemes();
    let checked = 0;
    for (const manifest of FITTING) {
      const themes = drawn.get(manifest.id);
      if (themes === undefined) continue;
      const widest = Math.max(...[...themes.values()].map((theme) => theme.text.letterSpacing));
      expect(designSpacingOf(manifest.id), manifest.id).toBeGreaterThanOrEqual(widest);
      // Its look's: the horizontal card is drawn in wider themes too.
      if (manifest.orientation === 'vertical') continue;
      // Not wider than it has to be: a wider one would leave a label larger than it can be.
      expect(designSpacingOf(manifest.id), manifest.id).toBe(widest);
      checked += 1;
    }
    // The cards, the packs of the sets and the standalone styles of the presets that say it.
    expect(checked).toBeGreaterThan(20);
  });

  it('reads the built-in themes, which are all there are', () => {
    expect([...THEMES.keys()].sort()).toEqual([...BUILTIN_THEME_IDS].sort());
  });
});

describe('the styles looked at with the letters spaced wide', () => {
  it('are the ones that read the theme letter spacing: the cards, the packs of the sets and 13 standalone styles', () => {
    const ids = [...SPACING_READERS];
    const standalone = spacedStandalonePacks().map(({ manifest }) => manifest.id);
    expect(standalone.sort()).toEqual([
      'builtin:accuracy.small',
      'builtin:combo.box',
      'builtin:combo.small',
      'builtin:hitError.ur',
      'builtin:keys.trail',
      'builtin:leaderboard.avatar',
      'builtin:leaderboard.card',
      'builtin:leaderboard.compact',
      'builtin:mapInfo.broadcast',
      'builtin:pp.box',
      'builtin:pp.fc',
      'builtin:pp.plain',
      'builtin:strainGraph.area',
    ]);
    expect(ids.filter((id) => /^builtin:(playerCard|beatmapCard|results)\./.test(id))).toHaveLength(
      3 * LOOK_IDS.length + VERTICAL_CARDS + RESULTS_OF_TWO,
    );
    const sets = ids.filter(
      (id) => lookOfPack(id) !== null && !/^builtin:(playerCard|beatmapCard|results)\./.test(id),
    );
    expect(perLook(sets)).toEqual(SETS_BY_LOOK);
  });

  it('include a style that reads it, whoever writes it', () => {
    const reader = {
      id: 'test:score.reader',
      root: [{ type: 'text', text: 'x', letterSpacing: 'theme.letterSpacing * 12' }],
    } as unknown as StylePackManifest;
    const other = {
      id: 'test:score.other',
      root: [{ type: 'text', text: 'x' }],
    } as unknown as StylePackManifest;
    expect(readsThemeSpacing(reader)).toBe(true);
    expect(readsThemeSpacing(other)).toBe(false);
  });
});

describe('the badges label of the player card with the letters spaced wide', () => {
  const measurers: readonly (readonly [string, (fonts: Fonts) => TextMeasurer])[] = [
    ['fixed-width', () => MEASURER],
    ['the fonts of the theme', (fonts) => fontMeasurer(fonts)],
  ];
  for (const [name, measuring] of measurers) {
    it(`ends before the first badge picture (${name})`, () => {
      let looked = 0;
      for (const look of LOOK_IDS) {
        const cases = lookCases((theme) => spacedTheme(theme, theme.fonts, 0.5)).filter(
          (one) => one.pack === `builtin:playerCard.${look}`,
        );
        for (const one of cases) {
          const frame = one.frame(measuring(one.request.theme.fonts), one.moments[0]!);
          const label = checkTextBoxes(frame, one.box).texts.find(
            (box) => box.id === 'badge-label',
          );
          const pictures = boxesOfIds(frame, new Set(['badge']));
          if (label === undefined || pictures.length === 0) continue;
          looked += 1;
          expect(
            label.x1,
            `${look} ${one.where}: the label ends at ${label.x1}, the first badge starts at ${pictures[0]![0]}`,
          ).toBeLessThanOrEqual(Math.min(...pictures.map((box) => box[0])));
        }
      }
      expect(looked).toBeGreaterThanOrEqual(4);
    });
  }
});

describe('a card text that fits its letter spacing', () => {
  const context = { tokens: ARC_CARD_TOKENS } as unknown as PartContext;
  const spec = { id: 'x', text: 'x', size: 20, weight: 400, colour: 'theme.text' } as const;

  it('is refused when it is not a caption, which has no letter spacing to fit', () => {
    expect(() => cardText(context, { ...spec, fitsSpacing: true })).toThrow(/not a caption/);
  });

  it("says the look's spacing when it is a caption", () => {
    const node = cardText(context, { ...spec, caption: true, fitsSpacing: true });
    expect(node.fitSpacing).toBe(`${ARC_CARD_TOKENS.fitSpacing}em`);
  });
});
