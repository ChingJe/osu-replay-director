/**
 * The Difficulty badge of every look but the plain one, which fills another part of the element
 * with the colour of the difficulty. What the looks share is checked on Arc's (`set-arc-badge.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import {
  LISTED_SET_MANIFESTS,
  SETS,
  VARIANT_MANIFESTS,
} from '../src/style-packs/builtin/sets/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import type { StyleNode } from '../src/style-packs/types.ts';
import { formatStars, starColor } from '../src/star-colors.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { fontCombinations, spacedTheme } from './look-spacing.ts';
import { find, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const ARC_BADGE = VARIANT_MANIFESTS.find((manifest) => manifest.id === 'builtin:stars.arc-badge')!;

/**
 * The shapes in the colour of the difficulty and what is written on it, of each look: the
 * contrast is the least the ink has on that colour.
 */
const LOOKS = [
  { id: 'block', coloured: ['colour', 'edge'], inked: ['star'], contrast: 4 },
  { id: 'arcade', coloured: ['plate', 'star'], inked: ['value', 'coin'], contrast: 4 },
  { id: 'riso', coloured: ['colour'], inked: ['star'], contrast: 3.5 },
  { id: 'visor', coloured: ['cell'], inked: ['label', 'value'], contrast: 4 },
  { id: 'facet', coloured: ['plate'], inked: ['value', 'star'], contrast: 4 },
].map((look) => ({
  ...look,
  tokens: SETS.find((tokens) => tokens.id === look.id)!,
  manifest: VARIANT_MANIFESTS.find((manifest) => manifest.id === `builtin:stars.${look.id}-badge`)!,
}));

/** 0 to 12 stars, one tenth at a time. */
const RATINGS = Array.from({ length: 121 }, (_, tenths) => tenths / 10);

function rated(stars: number | null, params: Record<string, boolean> = {}): PackState {
  return state('normal', {
    values: {
      stars,
      'stars.text': stars === null ? null : formatStars(stars),
      'stars.colour': stars === null ? null : colourOfHex(starColor(stars)),
    },
    params,
  });
}

/** The colour the node `id` is filled with or written in. */
function colourOf(nodes: readonly FrameNode[], id: string): Colour {
  const node = find(nodes, id)! as unknown as { type: string; colour?: Colour; fill?: Colour };
  return (node.type === 'text' ? node.colour : node.fill)!;
}

/** How bright a colour is, 0 to 1 (WCAG). */
function brightness({ r, g, b }: Colour): number {
  const [red, green, blue] = [r, g, b].map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The contrast of two colours, 1 to 21 (WCAG). */
function contrastOf(a: Colour, b: Colour): number {
  const [dark, light] = [brightness(a), brightness(b)].sort((x, y) => x - y) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

it('is there in every look but Hairline', () => {
  const badges = VARIANT_MANIFESTS.filter((manifest) => manifest.id.endsWith('-badge'));
  expect(badges.map((manifest) => manifest.id)).toEqual(
    SETS.filter((tokens) => tokens.id !== 'hairline').map(
      (tokens) => `builtin:stars.${tokens.id}-badge`,
    ),
  );
});

describe.each(LOOKS)('the $id difficulty badge', ({ tokens, manifest, ...look }) => {
  const draw = (at: PackState, theme: Readonly<ComponentTheme> = tokens.theme): FrameNode[] =>
    frameIn(manifest, at, theme);

  it('is listed after the look’s own stars, with the option of Arc’s', () => {
    expect(manifest.name).toBe(`${tokens.name}: Difficulty badge`);
    expect(manifest.params).toEqual(ARC_BADGE.params);
    expect(manifest.box).toEqual(ARC_BADGE.box);
    const ids = LISTED_SET_MANIFESTS.filter((entry) => entry.type === 'stars').map(({ id }) => id);
    expect(ids.indexOf(manifest.id)).toBe(ids.indexOf(`builtin:stars.${tokens.id}`) + 1);
    const count = (nodes: readonly StyleNode[]): number =>
      nodes.reduce((sum, node) => sum + 1 + count((node.children ?? []) as StyleNode[]), 0);
    expect(count(manifest.root)).toBeLessThanOrEqual(STYLE_PACK_LIMITS.primitives);
  });

  it('is in the colour the application gives the rating, and writes the rating', () => {
    for (const stars of [0.05, 1.2, 4.5, 6.4, 7.9, 9.3, 12.34]) {
      const nodes = draw(rated(stars));
      for (const id of look.coloured) {
        expect(colourOf(nodes, id), `${id} at ${stars}`).toEqual(colourOfHex(starColor(stars)));
      }
      expect(text(nodes, 'value')).toBe(formatStars(stars));
    }
  });

  it('is in the accent with Difficulty colour off, and nothing without a rating', () => {
    const off = draw(rated(9, { difficulty: false }));
    for (const id of look.coloured) {
      expect(colourOf(off, id), id).toEqual(colourOfHex(tokens.theme.accent));
    }
    expect(text(off, 'value')).toBe('9.00');
    expect(draw(rated(null))).toEqual([]);
  });

  it(`has a contrast of ${look.contrast} on that colour from 0 to 12 stars, and on the accent`, () => {
    for (const at of [...RATINGS.map((stars) => rated(stars)), rated(9, { difficulty: false })]) {
      const nodes = draw(at);
      const plate = colourOf(nodes, look.coloured[0]!);
      for (const id of look.inked) {
        expect(
          contrastOf(colourOf(nodes, id), plate),
          `${id} at ${String(at.values?.['stars.text'])}`,
        ).toBeGreaterThanOrEqual(look.contrast);
      }
    }
  });

  it('keeps that contrast in a theme whose text is light on dark or dark on light', () => {
    const { colours } = tokens.theme;
    const turned = {
      ...tokens.theme,
      colours: { ...colours, text: colours.surface, surface: colours.text },
    };
    for (const stars of RATINGS) {
      const nodes = draw(rated(stars), turned);
      const plate = colourOf(nodes, look.coloured[0]!);
      for (const id of look.inked) {
        expect(contrastOf(colourOf(nodes, id), plate), `${id} at ${stars}`).toBeGreaterThanOrEqual(
          look.contrast,
        );
      }
    }
  });

  it('keeps its texts apart and inside at two digits, in every font and letter spacing', () => {
    for (const [name, fonts] of fontCombinations(tokens.theme.fonts)) {
      const measurer = fontMeasurer(fonts);
      for (const spacing of [tokens.theme.text.letterSpacing, 0.5]) {
        for (const stars of [12.34, 88.88]) {
          const theme = spacedTheme(tokens.theme, fonts, spacing);
          const nodes = draw({ ...rated(stars), measurer }, theme);
          expect(
            checkTextBoxes(nodes, manifest.box, measurer, fonts).violations,
            `${name} ${spacing} ${stars}`,
          ).toEqual([]);
        }
      }
    }
  });

  it('writes a rating of a few hundred thousand stars smaller, and one of 99.99 at its full size', () => {
    const measurer = fontMeasurer(tokens.theme.fonts);
    const shrink = (stars: number) =>
      find<TextFrame>(draw({ ...rated(stars), measurer }), 'value')!.shrink;
    expect(shrink(99.99)).toBe(1);
    expect(shrink(123456.78)).toBeLessThan(1);
  });
});
