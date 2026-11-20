/**
 * Long numbers stay in their room: the texts that hold a count, the accuracy or a line of
 * counts are squeezed to the width they have, in every set, so that a large value does not run
 * into what stands beside it. The measurer of the frame tests is a fixed-width one, so these
 * check that a text is held to its limit (and where the limit lies), not how wide a font is.
 */
import { describe, expect, it } from 'vitest';
import type { TextFrame } from '../src/style-pack/run/frame-types.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS } from './set-pack-states.ts';

describe('the keys', () => {
  for (const { tokens } of CHECKED_SETS) {
    it(`keep a five-digit count in its column in the ${tokens.id} set`, () => {
      const { draw } = setDrawing(tokens);
      const keys = draw('keys', state('normal', { values: { 'k1.count': 12345 } }));
      const count = find<TextFrame>(keys, 'count-1')!;
      const { width, inset } = tokens.keys.count;
      expect(count.text).toBe('12345');
      expect(count.textWidth).toBeLessThanOrEqual(width - inset);
      // It is right-aligned, so the column's left edge is where a long count ends up.
      const unit = find<TextFrame>(keys, 'speed-unit-1');
      if (unit !== undefined) {
        expect(count.x - count.textWidth).toBeGreaterThanOrEqual(unit.x + unit.textWidth);
      }
    });
  }
});
