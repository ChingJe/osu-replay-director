/**
 * Long numbers stay in their room: the texts that hold a count, the accuracy or a line of
 * counts are squeezed to the width they have, in every set, so that a large value does not run
 * into what stands beside it. The measurer of the frame tests is a fixed-width one, so these
 * check that a text is held to its limit (and where the limit lies), not how wide a font is.
 */
import { describe, expect, it } from 'vitest';
import type { GroupFrame, TextFrame } from '../src/style-pack/run/frame-types.ts';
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

describe('the accuracy of a set with labels', () => {
  for (const { tokens } of CHECKED_SETS.filter(
    ({ tokens }) => tokens.topRow.shape.kind === 'stacked',
  )) {
    it(`keeps a full 100.00% SSH inside its box in the ${tokens.id} set`, () => {
      const { draw, pack } = setDrawing(tokens);
      const full = state('normal', { values: { 'accuracy.text': '100.00', grade: 'SSH' } });
      const line = find<GroupFrame>(draw('accuracy', full), 'line')!;
      const parts = line.children as TextFrame[];
      expect(parts.map((part) => part.text)).toEqual(['100.00', '%', ' SSH']);
      expect(parts.reduce((sum, part) => sum + part.textWidth, 0)).toBeLessThanOrEqual(
        pack('accuracy').box.width,
      );
    });
  }
});
