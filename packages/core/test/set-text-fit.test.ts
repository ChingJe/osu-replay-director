/**
 * Long numbers stay in their room: the texts that hold a count, the accuracy or a line of
 * counts are squeezed to the width they have, in every set, so that a large value does not run
 * into what stands beside it. The measurer of the frame tests is a fixed-width one, so these
 * check that a text is held to its limit (and where the limit lies), not how wide a font is.
 */
import { describe, expect, it } from 'vitest';
import type { GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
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

describe('the hit error counts', () => {
  for (const { tokens } of CHECKED_SETS.filter(({ tokens }) => tokens.hitError.countFit !== null)) {
    it(`keep a six-digit count inside its cell in the ${tokens.id} set`, () => {
      const { draw, pack } = setDrawing(tokens);
      const wide = state('normal', {
        values: {
          'count.ok': 123_456,
          'count.meh': 234_567,
          'count.miss': 345_678,
          'count.sliderBreak': 456_789,
        },
      });
      const frames = draw('hitError', wide);
      const cell = (pack('hitError').box.width - 2 * 12) / 4;
      for (const id of ['ok', 'meh', 'miss', 'break']) {
        const label = find<TextFrame>(frames, `${id}-label`)!;
        const value = find<TextFrame>(frames, `${id}-value`)!;
        expect(label.textWidth + value.textWidth, id).toBeLessThanOrEqual(cell - 6);
      }
    });
  }
});

describe('the leaderboard rows of a set with lines', () => {
  for (const { tokens } of CHECKED_SETS.filter(
    ({ tokens }) => tokens.leaderboard.shape.kind === 'lines',
  )) {
    it(`keep a large combo and many misses clear of the accuracy in the ${tokens.id} set`, () => {
      const { draw } = setDrawing(tokens);
      const long = state('normal', {
        values: {
          'leaderboard.rows': [
            {
              rank: 1,
              'rank.text': '1',
              name: 'Alder',
              avatar: null,
              pp: 702,
              score: 99_999_999,
              'score.total': 99_999_999,
              accuracy: 1,
              'combo.max': 12_345,
              'count.miss': 1234,
              mods: 'HDDT',
              grade: 'S',
              'grade.colour': colourOfHex('#f1c94a')!,
              'accuracy.text': '100.00',
              live: false,
            },
          ],
        },
      });
      const row = (
        find<GroupFrame>(draw('leaderboard', long), 'rows')!.children as GroupFrame[]
      )[0]!;
      const { nameX } = tokens.leaderboard.shape as { nameX: number };
      const parts = ['score', 'combo', 'misses'].map((id) => find<TextFrame>(row.children, id)!);
      const accuracy = find<TextFrame>(row.children, 'accuracy')!;
      // The details group lays its parts out in a row from the name's x, 12 px apart.
      const details = parts.reduce((sum, part) => sum + part.textWidth, 0) + 2 * 12;
      expect(parts.map((part) => part.text)).toEqual(['100.0M', '12,345X', '1234 MISS']);
      expect(nameX + details).toBeLessThanOrEqual(accuracy.x - accuracy.textWidth);
    });
  }
});

describe('the leaderboard rows of a set with slabs', () => {
  for (const { tokens } of CHECKED_SETS.filter(
    ({ tokens }) => tokens.leaderboard.shape.kind === 'slabs',
  )) {
    const row = (over: Record<string, unknown>) => {
      const { draw } = setDrawing(tokens);
      const long = state('normal', {
        values: {
          'leaderboard.rows': [
            {
              rank: 1,
              'rank.text': '1',
              name: 'Alder',
              avatar: null,
              pp: 702,
              score: 99_999_999,
              'score.total': 99_999_999,
              accuracy: 1,
              'combo.max': 12_345,
              'count.miss': 123,
              mods: 'HDDT',
              grade: 'S',
              'grade.colour': colourOfHex('#f1c94a')!,
              'accuracy.text': '100.00',
              live: false,
              ...over,
            },
          ],
        },
      });
      const rows = find<GroupFrame>(draw('leaderboard', long), 'rows')!.children as GroupFrame[];
      return (id: string) => find<TextFrame>(rows[0]!.children, id)!;
    };
    /** The left and right edge of a text in the content's own coordinates. */
    const span = (frame: TextFrame): readonly [number, number] => {
      const right = frame.align === 'right' ? frame.x : frame.x + frame.textWidth;
      return [right - frame.textWidth, right];
    };

    it(`keep three-digit misses clear of the combo in the ${tokens.id} set`, () => {
      const at = row({});
      expect(at('misses').text).toBe('123');
      expect(span(at('combo'))[1]).toBeLessThan(span(at('misses'))[0]);
      // Far more digits than a play has are squeezed instead of running together.
      const more = row({ 'count.miss': 123_456, 'combo.max': 12_345_678 });
      expect(span(more('combo'))[1]).toBeLessThan(span(more('misses'))[0]);
      expect(span(more('score'))[1]).toBeLessThan(span(more('combo'))[0]);
    });

    it(`keep a long name clear of the grade in the ${tokens.id} set`, () => {
      const at = row({ name: 'A name that is much too long' });
      const grade = at('grade');
      expect(span(at('name'))[1]).toBeLessThan(grade.x - grade.textWidth / 2);
    });
  }
});
