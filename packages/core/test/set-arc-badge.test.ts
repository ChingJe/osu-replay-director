/**
 * What Arc's Difficulty badge draws: the star rating on a plate in the colour of the difficulty
 * (the value the application gives, no ramp of its own), with dark or light ink as the plate's
 * brightness says, the accent with the option off, and nothing without a rating.
 */
import { describe, expect, it } from 'vitest';
import { VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import type { FrameNode, PolygonFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { formatStars, starColor } from '../src/star-colors.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { find, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const BADGE = VARIANT_MANIFESTS.find((manifest) => manifest.id === 'builtin:stars.arc-badge')!;

/** A play of a beatmap of `stars` stars, with the colour the application gives the rating. */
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

const draw = (at: PackState): FrameNode[] => frameIn(BADGE, at, ARC_THEME);
const plateOf = (nodes: FrameNode[]): PolygonFrame => find<PolygonFrame>(nodes, 'plate')!;

const DARK = colourOfHex('#0b0b0c');
const LIGHT = colourOfHex('#fff3cf');

describe('the Arc difficulty badge', () => {
  it('fills the plate with the colour the application gives the rating, and writes the rating', () => {
    for (const stars of [0.05, 1.25, 2.9, 4.9, 6.7, 9, 10]) {
      const nodes = draw(rated(stars));
      expect(plateOf(nodes).fill, String(stars)).toEqual(colourOfHex(starColor(stars)));
      expect(text(nodes, 'value')).toBe(formatStars(stars));
    }
    // Whatever colour that is: the style has no ramp of its own.
    const other = state('normal', {
      values: { stars: 5, 'stars.text': '5.00', 'stars.colour': colourOfHex('#123456') },
    });
    expect(plateOf(draw(other)).fill).toEqual(colourOfHex('#123456'));
    expect(JSON.stringify(BADGE)).not.toMatch(/#4290fb|#c645b8|#18158e/i);
  });

  it('writes dark on a bright plate and light on a dark one, at the brightness of 0.18', () => {
    const ink = (stars: number) => {
      const nodes = draw(rated(stars));
      const colour = find<TextFrame>(nodes, 'value')!.colour;
      expect(find<PolygonFrame>(nodes, 'star')!.fill, String(stars)).toEqual(colour);
      return colour;
    };
    expect(ink(5.99)).toEqual(DARK);
    expect(ink(6.0)).toEqual(DARK);
    expect(ink(6.99)).toEqual(LIGHT);
    expect(ink(7.0)).toEqual(LIGHT);
    expect(ink(8.5)).toEqual(LIGHT);
  });

  it('draws nothing without a rating, and the plate in the accent with Difficulty colour off', () => {
    expect(draw(rated(null))).toEqual([]);
    const off = draw(rated(9, { difficulty: false }));
    expect(plateOf(off).fill).toEqual(colourOfHex(ARC_THEME.accent));
    // Dark ink: the accent is bright.
    expect(find<TextFrame>(off, 'value')!.colour).toEqual(DARK);
    expect(text(off, 'value')).toBe('9.00');
  });
});
