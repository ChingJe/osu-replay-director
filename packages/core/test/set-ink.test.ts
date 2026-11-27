/**
 * The ink of a set: a set whose tokens have one gives every pack an `ink` option, and the text of
 * its packs takes its colour from it instead of from the theme's text and muted roles. The sets
 * of the built-ins that have none do not change. Checked with a copy of the Arc tokens that has an
 * ink, because the sets themselves are checked in their own tests.
 */
import { describe, expect, it } from 'vitest';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import type { PolygonFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';

const INKED: SetTokens = { ...ARC_TOKENS, ink: { muted: 0.6 } };

const colourOf = (frames: ReturnType<ReturnType<typeof setDrawing>['draw']>, id: string) =>
  find<TextFrame>(frames, id)!.colour;

describe('a set with an ink', () => {
  it('gives each of its packs the ink option, a colour that starts as the text colour', () => {
    for (const manifest of setManifests(INKED)) {
      const ink = (manifest.params ?? []).filter((param) => param.key === 'ink');
      expect(ink, manifest.id).toEqual([
        { key: 'ink', kind: 'colour', label: 'Ink', default: 'text' },
      ]);
      expect(validateStylePack(manifest, ['style.json'], { allowBuiltin: true }).ok).toBe(true);
    }
  });

  it('writes in the ink, and a share of it for the secondary text', () => {
    const { draw } = setDrawing(INKED);
    expect(colourOf(draw('score'), 'value')).toEqual(colourOfHex('#f0f0f0'));
    const dark = state('normal', { params: { ink: colourOfHex('#161616')! } });
    expect(colourOf(draw('score', dark), 'value')).toEqual(colourOfHex('#161616'));
    expect(colourOf(draw('combo', dark), 'rest')).toMatchObject({
      ...colourOfHex('#161616'),
      a: 0.6,
    });
  });

  it('is left out of a set that writes in the roles of the theme', () => {
    for (const manifest of setManifests(ARC_TOKENS)) {
      expect(
        (manifest.params ?? []).map((param) => param.key),
        manifest.id,
      ).not.toContain('ink');
    }
    const { draw } = setDrawing(ARC_TOKENS);
    expect(colourOf(draw('combo'), 'rest')).toEqual(colourOfHex('#9aa0a6'));
  });
});

describe('the health track of a set with an ink and a curve', () => {
  it('is drawn at the set’s alpha, in the colour option or in the ink', () => {
    const faint = { ...INKED, health: { ...INKED.health, trackAlpha: 0.4 } };
    const stroke = (tokens: SetTokens, params = {}) =>
      find<PolygonFrame>(
        setDrawing(tokens).draw('health', state('normal', { params })),
        'track-left',
      )!.stroke!.colour;
    expect(stroke(INKED)).toMatchObject({ ...colourOfHex('#23272c'), a: 1 });
    expect(stroke(faint)).toMatchObject({ ...colourOfHex('#23272c'), a: 0.4 });
    const inked = { ...faint, palette: { ...faint.palette, track: 'ink' } };
    expect(stroke(inked, { ink: colourOfHex('#161616')! })).toMatchObject({
      ...colourOfHex('#161616'),
      a: 0.4,
    });
  });
});
