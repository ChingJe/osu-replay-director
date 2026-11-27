/**
 * The bar of the hit error module of a set: three bands in the colours of the judgements, or one
 * line with a tick at the edge of each window. Checked with a copy of the Arc tokens, because the
 * sets themselves are checked in their own tests.
 */
import { describe, expect, it } from 'vitest';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import type { RectFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';

const LINED: SetTokens = {
  ...ARC_TOKENS,
  hitError: {
    ...ARC_TOKENS.hitError,
    bar: { kind: 'line', thickness: 1, line: '#444444', tick: '#888888' },
  },
};

describe('a hit error bar of bands', () => {
  it('has a band for each window and no line', () => {
    const frames = setDrawing(ARC_TOKENS).draw('hitError');
    for (const id of ['band-50', 'band-100', 'band-300'])
      expect(find(frames, id), id).toBeDefined();
    expect(find(frames, 'line')).toBeUndefined();
  });
});

describe('a hit error bar of a line', () => {
  const { draw } = setDrawing(LINED);
  const rect = (id: string, at = state('normal')): RectFrame =>
    find<RectFrame>(draw('hitError', at), id)!;

  it('has a line along the middle of the bar and no bands', () => {
    const frames = draw('hitError');
    for (const id of ['band-50', 'band-100', 'band-300'])
      expect(find(frames, id), id).toBeUndefined();
    // The panel's bar is 6 px high at y 28, from x 12 across the panel's 264 px.
    expect(rect('line')).toMatchObject({ x: 12, y: 30.5, width: 264, height: 1 });
    expect(rect('line').fill).toEqual(colourOfHex('#444444'));
  });

  it('puts a tick at the edge of each window, the outer ones at the ends of the bar', () => {
    // The windows are 40, 80 and 120 ms in the standard state: on a bar 264 px wide that is a
    // third, two thirds and all of its half width (132 px) either side of the middle (x 144).
    const at = (id: string): number => rect(id).x;
    expect(at('tick-50-early')).toBe(12);
    expect(at('tick-100-early')).toBeCloseTo(55.5, 5);
    expect(at('tick-300-early')).toBeCloseTo(99.5, 5);
    expect(at('tick-300-late')).toBeCloseTo(187.5, 5);
    expect(at('tick-100-late')).toBeCloseTo(231.5, 5);
    expect(at('tick-50-late')).toBe(275);
    expect(rect('tick-300-early')).toMatchObject({ y: 28, width: 1, height: 6 });
    expect(rect('tick-300-early').fill).toEqual(colourOfHex('#888888'));
  });

  it('moves with the panel: across the whole box with the panel off', () => {
    const off = state('panel-off');
    expect(rect('line', off)).toMatchObject({ x: 0, width: 288, y: 27.5 });
    expect(rect('tick-50-late', off).x).toBe(287);
  });
});
