/**
 * A text that is wider than its `maxWidth`: shrunk in width only (the default), or in both
 * directions (`shrink: "both"`), never below `minShrink`, and with `wrap` shrunk by the width it
 * has on one line and then broken for the room the shrunk text has.
 */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** The frame of a text of 10 px (a character is 5 px wide, the ascent 8, the descent 2). */
function shrunk(node: Json, text = 'abcdefgh'): TextFrame {
  const manifest = packWith({ root: [{ type: 'text', text, size: 10, ...node }] });
  return only(frameOf(manifest), 'text');
}

function problems(root: unknown[]): string[] {
  const result = validateStylePack({ ...minimalPack(), root }, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('a text shrunk to its maxWidth', () => {
  it('is squeezed in width only by default, as it always was', () => {
    const text = shrunk({ maxWidth: 20 });
    expect(text).toMatchObject({ shrink: 0.5, textWidth: 20, ascent: 8, descent: 2 });
    expect(text.shrinkBoth).toBeUndefined();
    expect(shrunk({ maxWidth: 20, shrink: 'x' })).toMatchObject({ shrink: 0.5, ascent: 8 });
  });

  it('is shrunk as much in height with shrink both', () => {
    const text = shrunk({ maxWidth: 20, shrink: 'both' });
    expect(text).toMatchObject({ shrink: 0.5, textWidth: 20, ascent: 4, descent: 1 });
    expect(text.shrinkBoth).toBe(true);
  });

  it('is not shrunk when it fits, or without a maxWidth', () => {
    for (const shrink of ['x', 'both']) {
      const fits = shrunk({ maxWidth: 40, shrink });
      expect(fits).toMatchObject({ shrink: 1, textWidth: 40, ascent: 8 });
      expect(fits.shrinkBoth).toBeUndefined();
      expect(shrunk({ shrink }).shrink).toBe(1);
      expect(shrunk({ maxWidth: 0, shrink }).shrink).toBe(1);
    }
  });

  it('is not shrunk below minShrink', () => {
    expect(shrunk({ maxWidth: 10, minShrink: 0.8 })).toMatchObject({ shrink: 0.8, textWidth: 32 });
    const both = shrunk({ maxWidth: 10, minShrink: 0.8, shrink: 'both' });
    expect(both).toMatchObject({ shrink: 0.8, textWidth: 32 });
    expect(both.ascent).toBeCloseTo(6.4, 9);
    // Where the shrink is above the least, the least does not matter.
    expect(shrunk({ maxWidth: 30, minShrink: 0.5 }).shrink).toBe(0.75);
    // The least is held to 0–1 when it comes from an expression.
    expect(shrunk({ maxWidth: 10, minShrink: 'box.width' }).shrink).toBe(1);
    expect(shrunk({ maxWidth: 10, minShrink: '0 - box.width' }).shrink).toBe(0.25);
  });

  it('has the same width of the text as the line it shrinks, with the shadow counted in', () => {
    const text = shrunk({ maxWidth: 25, shadow: { x: 0, y: 5, colour: '#000000' } });
    // The width Pixi measures with a shadow includes its distance (5).
    expect(text.shrink).toBeCloseTo(25 / 45, 9);
  });
});

describe('a text that wraps and is shrunk', () => {
  /** 'abcd efgh' is 45 px on one line; 4 characters (20 px) are a line unshrunk. */
  function wrapped(node: Json): TextFrame {
    return shrunk({ wrap: true, width: 20, height: 40, shrink: 'both', ...node }, 'abcd efgh');
  }

  it('is shrunk by its one-line width, then breaks at the width divided by the shrink', () => {
    const text = wrapped({ maxWidth: 30 });
    expect(text.shrink).toBeCloseTo(2 / 3, 9);
    // At 20 / (2/3) = 30 px six characters fit: the lines are 'abcd' and 'efgh'.
    expect(text.lines).toHaveLength(2);
    expect(text.lines[0]!.width).toBeCloseTo((4 * 5 * 2) / 3, 9);
    expect(text.lines[0]!.height).toBeCloseTo(20 / 3, 9);
    expect(text.lines[1]!.y).toBeCloseTo(20 / 3, 9);
    expect(text.shrinkBoth).toBe(true);
    expect(text.ascent).toBeCloseTo(16 / 3, 9);
  });

  it('breaks into more lines unshrunk, and is the same without a maxWidth', () => {
    // Unshrunk, a line holds four characters: 'abcd', 'efgh'.
    expect(wrapped({}).lines).toHaveLength(2);
    // A tighter box makes three lines unshrunk, and fewer once the shrink gives the room.
    const tight = wrapped({ width: 15 });
    expect(tight.lines.length).toBeGreaterThanOrEqual(3);
    const roomy = wrapped({ width: 15, maxWidth: 15 });
    expect(roomy.shrink).toBeCloseTo(1 / 3, 9);
    // 15 / (1/3) = 45 px: the whole text fits one line, which is 45 / 3 = 15 px wide.
    expect(roomy.lines).toHaveLength(1);
    expect(roomy.lines[0]!.width).toBeCloseTo(15, 9);
  });

  it('is not shrunk below minShrink, and then breaks for the room it has', () => {
    const text = wrapped({ maxWidth: 15, minShrink: 0.5, width: 15 });
    expect(text.shrink).toBe(0.5);
    // 15 / 0.5 = 30 px: six characters, so 'abcd' and 'efgh'.
    expect(text.lines).toHaveLength(2);
    expect(text.lines[0]!.width).toBe(10);
  });

  /** The bottom of the last line, from the top of the box. */
  const bottom = (text: TextFrame): number => {
    const last = text.lines[text.lines.length - 1]!;
    return last.y + last.height;
  };

  it('is shrunk until its lines are no taller than maxHeight', () => {
    // Unshrunk it is two lines of 10 px: 20 px tall.
    expect(bottom(wrapped({}))).toBeCloseTo(20, 9);
    const text = wrapped({ maxHeight: 12 });
    expect(text.shrink).toBeLessThan(1);
    expect(text.shrink).toBeGreaterThan(0.5);
    expect(bottom(text)).toBeLessThanOrEqual(12 + 1e-9);
    expect(bottom(text)).toBeGreaterThan(12 - 1);
    expect(text.text).toBe('abcd efgh');
    // A text that fits is left alone, and the width limit still applies together with it.
    expect(wrapped({ maxHeight: 30 }).shrink).toBe(1);
    expect(wrapped({ maxHeight: 30, maxWidth: 30 }).shrink).toBeCloseTo(2 / 3, 9);
  });

  it('ends with an ellipsis when minShrink is not enough for maxHeight', () => {
    const text = wrapped({ maxHeight: 12, minShrink: 0.9 });
    expect(text.shrink).toBe(0.9);
    expect(text.text).toBe('abc…');
    expect(bottom(text)).toBeLessThanOrEqual(12);
    // Not even the ellipsis fits: it is all there is.
    expect(wrapped({ maxHeight: 5, minShrink: 0.9 }).text).toBe('…');
  });

  it('is cut between the letters a reader sees, never inside one', () => {
    // A letter with a combining accent, an emoji with a skin tone and a flag are one letter each
    // but two code points (a flag is two regional indicators): a cut after the first of them
    // would leave half a letter before the ellipsis.
    const letters = ['e\u0301', '\u{1F44D}\u{1F3FD}', '\u{1F1EF}\u{1F1F5}'];
    const whole = 'abc' + letters.join('') + 'cd'.repeat(10);
    const seen = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(whole)].map(
      (part) => part.segment,
    );
    const kept = new Set<number>();
    // Every height from one line to five: the cut falls in different places.
    for (let lines = 1; lines <= 5; lines++) {
      const text = shrunk(
        {
          wrap: true,
          width: 25,
          height: 80,
          shrink: 'both',
          maxHeight: lines * 10 + 0.5,
          minShrink: 1,
        },
        whole,
      );
      expect(text.text.endsWith('…')).toBe(true);
      const start = text.text.slice(0, -1);
      // What stands before the ellipsis is the first letters of the text, whole (the space the
      // cut may leave at its end is dropped).
      const count = seen.findIndex(
        (_, at) =>
          seen
            .slice(0, at + 1)
            .join('')
            .trimEnd() === start,
      );
      expect(count, `${JSON.stringify(start)} at ${lines} lines`).toBeGreaterThanOrEqual(0);
      kept.add(count);
    }
    // The cuts fell on a letter of two code points at least once, or the test says nothing.
    expect(kept.size).toBeGreaterThan(3);
    expect(
      [...kept].some((count) => count >= 2 && count <= 4),
      'a cut in the middle of the letters of two code points',
    ).toBe(true);
  });

  it('is a text of one line when wrap is off', () => {
    const text = wrapped({ wrap: false, maxWidth: 30 });
    expect(text.lines).toEqual([]);
    expect(text).toMatchObject({ shrink: 30 / 45 });
  });
});

describe('the checks of shrink and minShrink', () => {
  it('takes the keywords x and both', () => {
    expect(problems([{ type: 'text', text: 'a', shrink: 'both' }])).toEqual([]);
    expect(problems([{ type: 'text', text: 'a', shrink: 'x' }])).toEqual([]);
    expect(problems([{ type: 'text', text: 'a', shrink: 'y' }])).toEqual([
      'root[0].shrink: must be one of x, both, or var(--key) of an enum parameter',
    ]);
    expect(problems([{ type: 'text', text: 'a', shrink: 1 }])).toEqual([
      'root[0].shrink: must be one of x, both, or var(--key) of an enum parameter',
    ]);
  });

  it('holds minShrink to 0–1', () => {
    expect(problems([{ type: 'text', text: 'a', minShrink: 0 }])).toEqual([]);
    expect(problems([{ type: 'text', text: 'a', minShrink: 1 }])).toEqual([]);
    expect(problems([{ type: 'text', text: 'a', minShrink: 'box.width / 100' }])).toEqual([]);
    expect(problems([{ type: 'text', text: 'a', minShrink: 1.5 }])).toEqual([
      'root[0].minShrink: 1.5 is outside 0–1',
    ]);
    expect(problems([{ type: 'text', text: 'a', minShrink: -0.1 }])).toEqual([
      'root[0].minShrink: -0.1 is outside 0–1',
    ]);
    expect(problems([{ type: 'text', text: 'a', minShrink: '#fff' }])).toEqual([
      'root[0].minShrink: is colour, where number is wanted',
    ]);
  });

  it('lets a wrapping text have a maxWidth only when it shrinks in both directions', () => {
    const wrap = { type: 'text', text: 'a', wrap: true, width: 10, maxWidth: 5 };
    expect(problems([{ ...wrap, shrink: 'both' }])).toEqual([]);
    expect(problems([{ ...wrap, shrink: 'x' }])).toEqual([
      'root[0].maxWidth: cannot be used with wrap unless shrink is both: a wrapped text breaks at its width',
    ]);
    expect(problems([wrap])).toEqual([
      'root[0].maxWidth: cannot be used with wrap unless shrink is both: a wrapped text breaks at its width',
    ]);
  });

  it('has a maxHeight only on a text that wraps and shrinks in both directions', () => {
    const text = { type: 'text', text: 'a', wrap: true, width: 10, maxHeight: 5 };
    expect(problems([{ ...text, shrink: 'both' }])).toEqual([]);
    const refusal =
      'root[0].maxHeight: cannot be used unless the text wraps and shrink is both (or a parameter that can be): it is the height the lines of a wrapped text are shrunk to';
    expect(problems([text])).toEqual([refusal]);
    expect(problems([{ ...text, shrink: 'x' }])).toEqual([refusal]);
    expect(problems([{ type: 'text', text: 'a', maxHeight: 5, shrink: 'both' }])).toEqual([
      refusal,
    ]);
  });

  it('lets the shrink come from an enum parameter, and a text that wraps then keeps its width when it is x', () => {
    const params = [
      {
        key: 'how',
        kind: 'enum',
        label: 'Shrink',
        default: 'x',
        choices: [
          { value: 'x', label: 'Width' },
          { value: 'both', label: 'Both' },
        ],
      },
    ];
    const text = { type: 'text', text: 'abcd efgh', size: 10, wrap: true, width: 20, maxWidth: 30 };
    const manifest = packWith({ params, root: [{ ...text, shrink: 'var(--how)' }] });
    const both = only(frameOf(manifest, { params: { how: 'both' } }), 'text');
    expect(both.shrink).toBeCloseTo(2 / 3, 9);
    const plain = only(frameOf(manifest, { params: { how: 'x' } }), 'text');
    expect(plain.shrink).toBe(1);
    expect(plain.shrinkBoth).toBeUndefined();

    // A maxHeight is accepted with a shrink that is a parameter, and works when it is both.
    const { maxWidth: _width, ...heightText } = { ...text, maxHeight: 12 };
    const tall = packWith({
      params,
      root: [{ ...heightText, shrink: 'var(--how)' }],
    });
    expect(only(frameOf(tall, { params: { how: 'both' } }), 'text').shrink).toBeLessThan(1);
    expect(only(frameOf(tall, { params: { how: 'x' } }), 'text').shrink).toBe(1);
  });

  it('has shrink and minShrink on a text only', () => {
    expect(problems([{ type: 'rect', shrink: 'both' }])).toEqual([
      'root[0].shrink: is not a property of a rect node',
    ]);
    expect(problems([{ type: 'group', children: [], minShrink: 0.5 }])).toEqual([
      'root[0].minShrink: is not a property of a group node',
    ]);
  });
});
