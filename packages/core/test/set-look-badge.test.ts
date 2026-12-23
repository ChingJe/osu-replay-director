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
import type { LookId } from '../src/theme/looks.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { fontCombinations, spacedTheme } from './look-spacing.ts';
import { find, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const ARC_BADGE = VARIANT_MANIFESTS.find((manifest) => manifest.id === 'builtin:stars.arc-badge')!;

interface Inked {
  readonly id: string;
  readonly leastContrast: number;
  /** The see-through shapes over the coloured one that it reaches onto. */
  readonly over?: readonly string[];
}

const LOOKS: readonly {
  readonly id: LookId;
  readonly coloured: readonly [string, ...string[]];
  readonly inked: readonly Inked[];
}[] = [
  { id: 'block', coloured: ['colour', 'edge'], inked: [{ id: 'star', leastContrast: 4 }] },
  {
    id: 'arcade',
    coloured: ['plate', 'star'],
    inked: [
      { id: 'value', leastContrast: 4 },
      { id: 'coin', leastContrast: 4 },
    ],
  },
  { id: 'riso', coloured: ['colour'], inked: [{ id: 'star', leastContrast: 3.5 }] },
  {
    id: 'visor',
    coloured: ['cell'],
    inked: [
      { id: 'label', leastContrast: 4 },
      { id: 'value', leastContrast: 4 },
    ],
  },
  {
    id: 'facet',
    coloured: ['plate'],
    inked: [
      { id: 'value', leastContrast: 4 },
      // An exception for the diamond, which is a decoration: the rating beside it says the same.
      { id: 'star', leastContrast: 2.7, over: ['facet-light', 'facet-dark'] },
    ],
  },
];

const BADGES = LOOKS.map((look) => ({
  ...look,
  tokens: SETS.find((tokens) => tokens.id === look.id)!,
  manifest: VARIANT_MANIFESTS.find((manifest) => manifest.id === `builtin:stars.${look.id}-badge`)!,
}));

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

function laidOver(under: Colour, { r, g, b, a }: Colour): Colour {
  const mix = (below: number, above: number): number => below + (above - below) * a;
  return { ...under, r: mix(under.r, r), g: mix(under.g, g), b: mix(under.b, b) };
}

it('is there in every look but Hairline', () => {
  const badges = VARIANT_MANIFESTS.filter((manifest) => manifest.id.endsWith('-badge'));
  expect(badges.map((manifest) => manifest.id)).toEqual(
    SETS.filter((tokens) => tokens.id !== 'hairline').map(
      (tokens) => `builtin:stars.${tokens.id}-badge`,
    ),
  );
});

describe.each(BADGES)('the $id difficulty badge', ({ tokens, manifest, ...look }) => {
  const draw = (at: PackState, theme: Readonly<ComponentTheme> = tokens.theme): FrameNode[] =>
    frameIn(manifest, at, theme);

  const expectReadable = (at: PackState, theme?: Readonly<ComponentTheme>): void => {
    const nodes = draw(at, theme);
    const plate = colourOf(nodes, look.coloured[0]);
    for (const { id, leastContrast, over = [] } of look.inked) {
      const grounds = [plate, ...over.map((shape) => laidOver(plate, colourOf(nodes, shape)))];
      for (const [index, ground] of grounds.entries()) {
        expect(
          contrastOf(colourOf(nodes, id), ground),
          `${id} on ${['the colour', ...over][index]} at ${String(at.values?.['stars.text'])}`,
        ).toBeGreaterThanOrEqual(leastContrast);
      }
    }
  };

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

  it('can be read on what is under it from 0 to 12 stars, and on the accent', () => {
    for (const stars of RATINGS) expectReadable(rated(stars));
    expectReadable(rated(9, { difficulty: false }));
  });

  it('can be read there too in a theme with the text and the surface the other way round', () => {
    const { colours } = tokens.theme;
    const turned = {
      ...tokens.theme,
      colours: { ...colours, text: colours.surface, surface: colours.text },
    };
    for (const stars of RATINGS) expectReadable(rated(stars), turned);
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
