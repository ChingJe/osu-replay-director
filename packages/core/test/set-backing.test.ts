/**
 * What stands under the combo, the pp and the hit error panel: a plate with a rule in the accent,
 * or only a thin rule along the top edge. Checked with copies of the Arc tokens, because the sets
 * themselves are checked in their own tests.
 */
import { describe, expect, it } from 'vitest';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import type { RectFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';

const RULED: SetTokens = {
  ...ARC_TOKENS,
  backing: { kind: 'rule', noun: 'a thin rule', thickness: 1, colour: '#ffffff' },
};

describe('a set whose modules stand on a plate', () => {
  const { pack, draw } = setDrawing(ARC_TOKENS);

  it('draws the plate and a rule in the accent, and says so', () => {
    for (const type of ['combo', 'pp']) {
      expect(find(draw(type), 'plate'), type).toBeDefined();
      expect(find<RectFrame>(draw(type), 'rule')!.fill).toEqual(colourOfHex('#4aa3df'));
    }
    expect(pack('combo').description).toBe(
      'The combo and the highest combo so far on a leaning plate.',
    );
    expect(pack('pp').description).toBe(
      'The pp so far and the pp as a full combo from here on a leaning plate.',
    );
    const panel = draw('hitError');
    expect(find<RectFrame>(panel, 'plate')).toMatchObject({ width: 288, height: 56 });
    expect(find<RectFrame>(panel, 'rule')).toMatchObject({ width: 288, height: 3 });
  });
});

describe('a set whose modules stand on a rule', () => {
  const { pack, draw } = setDrawing(RULED);

  it('draws the rule alone, across the box, and puts the numbers under it', () => {
    for (const type of ['combo', 'pp']) {
      const frames = draw(type);
      expect(find(frames, 'plate'), type).toBeUndefined();
      expect(find<RectFrame>(frames, 'rule'), type).toMatchObject({ x: 0, width: 240, height: 1 });
      expect(find<RectFrame>(frames, 'rule')!.fill).toEqual(colourOfHex('#ffffff'));
      // The line of numbers is centred in what the rule leaves of the box.
      expect(find<TextFrame>(frames, 'value')!.y).toBeCloseTo(28.5, 5);
    }
  });

  it('draws no plate under the hit error panel either, and its rule is the backing', () => {
    for (const at of [state('normal'), state('panel-off')]) {
      expect(find(draw('hitError', at), 'plate')).toBeUndefined();
    }
    expect(find<RectFrame>(draw('hitError'), 'rule')).toMatchObject({ width: 288, height: 1 });
    expect(find(draw('hitError', state('panel-off')), 'rule')).toBeUndefined();
  });

  it('describes where the combo and the pp stand', () => {
    expect(pack('combo').description).toBe(
      'The combo and the highest combo so far under a thin rule.',
    );
    expect(pack('pp').description).toBe(
      'The pp so far and the pp as a full combo from here on, under a thin rule.',
    );
  });
});
