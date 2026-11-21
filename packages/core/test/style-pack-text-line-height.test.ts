/** The line height of a text that wraps: sizes of the font from one line to the next. */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-pack/validate.ts';
import type { TextFrame } from '../src/style-pack/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** 'abcd efgh' in a box 20 wide, size 10: two lines of four characters. */
function lines(node: Json): TextFrame {
  const manifest = packWith({
    root: [{ type: 'text', text: 'abcd efgh', size: 10, wrap: true, width: 20, ...node }],
  });
  return only(frameOf(manifest), 'text');
}

function problems(root: unknown[]): string[] {
  const result = validateStylePack({ ...minimalPack(), root }, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the line height of a text', () => {
  it('spaces the lines by that many sizes of the font', () => {
    const text = lines({ lineHeight: 1.25 });
    expect(text.lineHeight).toBe(1.25);
    expect(text.lines.map((line) => [line.y, line.height])).toEqual([
      [0, 12.5],
      [12.5, 12.5],
    ]);
  });

  it('is the font’s own, and is left out of the frame, when it is not written', () => {
    const text = lines({});
    expect('lineHeight' in text).toBe(false);
    expect(text.lines.map((line) => line.y)).toEqual([0, 10]);
  });

  it('places the block of lines by valign with the larger height', () => {
    const middle = lines({ lineHeight: 2, height: 100, valign: 'middle' });
    // Two lines of 20 px are 40 px high: the block starts 30 px down in a box of 100.
    expect(middle.lines.map((line) => line.y)).toEqual([30, 50]);
  });

  it('is held to 0.8–3 when it comes from an expression', () => {
    expect(lines({ lineHeight: 'box.width' }).lineHeight).toBe(3);
    expect(lines({ lineHeight: 'box.width * 0 + 0.1' }).lineHeight).toBe(0.8);
    expect(lines({ lineHeight: 'box.width * 0 + 1.5' }).lineHeight).toBe(1.5);
  });

  it('shrinks with a text that is shrunk in both directions', () => {
    const text = lines({ lineHeight: 1.5, shrink: 'both', maxWidth: 30 });
    expect(text.shrink).toBeCloseTo(2 / 3, 9);
    expect(text.lines[0]!.height).toBeCloseTo(15 * (2 / 3), 9);
  });

  it('is a text with no value left out, as every property is', () => {
    const manifest = packWith({
      root: [{ type: 'text', text: 'a', lineHeight: 'combo' }],
    });
    expect(frameOf(manifest)).toEqual([]);
  });
});

describe('the checks of lineHeight', () => {
  it('holds a number written out to 0.8–3, and takes an expression', () => {
    for (const value of [0.8, 1, 3]) {
      expect(problems([{ type: 'text', text: 'a', lineHeight: value }])).toEqual([]);
    }
    expect(problems([{ type: 'text', text: 'a', lineHeight: 0.79 }])).toEqual([
      'root[0].lineHeight: 0.79 is outside 0.8–3',
    ]);
    expect(problems([{ type: 'text', text: 'a', lineHeight: 3.01 }])).toEqual([
      'root[0].lineHeight: 3.01 is outside 0.8–3',
    ]);
    expect(problems([{ type: 'text', text: 'a', lineHeight: 'box.width / 300' }])).toEqual([]);
    expect(problems([{ type: 'text', text: 'a', lineHeight: '#fff' }])).toEqual([
      'root[0].lineHeight: is colour, where number is wanted',
    ]);
  });

  it('is a property of a text only', () => {
    expect(problems([{ type: 'rect', lineHeight: 1 }])).toEqual([
      'root[0].lineHeight: is not a property of a rect node',
    ]);
  });
});
