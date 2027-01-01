/**
 * A text that wraps (`wrap`): what the validator asks of it, how the frame places its lines, and
 * the template parameter that holds its text.
 */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

function problems(root: unknown[], params?: unknown[], formatVersion = 1): string[] {
  const pack = { ...minimalPack(), formatVersion, root, ...(params ? { params } : {}) };
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

/** The frame of a text node of 10 px size (a character is 5 px wide, a line 10 px high). */
function wrapped(node: Json, box = { width: 100, height: 40 }): TextFrame {
  const manifest = packWith({
    formatVersion: STYLE_PACK_FORMAT_VERSION,
    root: [{ type: 'text', size: 10, wrap: true, ...box, ...node }],
  });
  return only(frameOf(manifest), 'text');
}

describe('the checks of a text that wraps', () => {
  it('needs a width larger than 0, and does not shrink to a maxWidth', () => {
    expect(problems([{ type: 'text', text: 'a', wrap: true }])).toEqual([
      'root[0].width: is required when wrap is on',
    ]);
    expect(problems([{ type: 'text', text: 'a', wrap: true, width: 0 }])).toEqual([
      'root[0].width: must be larger than 0 when wrap is on',
    ]);
    expect(problems([{ type: 'text', text: 'a', wrap: true, width: 10, maxWidth: 5 }])).toEqual([
      'root[0].maxWidth: cannot be used with wrap unless shrink is both: a wrapped text breaks at its width',
    ]);
    // An expression gives a width that is not known until it is drawn.
    expect(problems([{ type: 'text', text: 'a', wrap: true, width: 'box.width' }])).toEqual([]);
    // Switched off, it is a text like any other.
    expect(problems([{ type: 'text', text: 'a', wrap: false, maxWidth: 5 }])).toEqual([]);
  });

  it('takes a switch, or an expression that gives one', () => {
    expect(problems([{ type: 'text', text: 'a', wrap: 'box.width > 5', width: 9 }])).toEqual([]);
    expect(problems([{ type: 'text', text: 'a', wrap: 'box.width', width: 9 }])).toEqual([
      'root[0].wrap: is number, where boolean is wanted',
    ]);
  });

  it('allows 2,000 characters of fixed text where a text of one line has 200', () => {
    const wrappedMax = STYLE_PACK_LIMITS.wrappedTextChars;
    expect(wrappedMax).toBe(2000);
    expect(
      problems([{ type: 'text', text: 'x'.repeat(wrappedMax), wrap: true, width: 9 }]),
    ).toEqual([]);
    expect(
      problems([{ type: 'text', text: 'x'.repeat(wrappedMax + 1), wrap: true, width: 9 }]),
    ).toEqual(['root[0].text: has more than 2000 characters of fixed text']);
    expect(problems([{ type: 'text', text: 'x'.repeat(201) }])).toEqual([
      'root[0].text: has more than 200 characters of fixed text',
    ]);
  });

  it('lets a template parameter hold up to 2,000 characters, and a text parameter 200', () => {
    const template = (maxLength: number) => [
      { key: 't', kind: 'template', label: 'T', default: 'a', maxLength, purpose: 'scene' },
    ];
    const root = [{ type: 'text', text: '{var(--t)}', wrap: true, width: 9 }];
    expect(problems(root, template(2000))).toEqual([]);
    expect(problems(root, template(2001))).toEqual([
      'params[0].maxLength: must be a whole number from 1 to 2000',
    ]);
    expect(
      problems(root, [{ key: 't', kind: 'text', label: 'T', default: 'a', maxLength: 201 }]),
    ).toEqual(['params[0].maxLength: must be a whole number from 1 to 200']);
  });
});

describe('the frame of a text that wraps', () => {
  it('breaks at spaces, and inside a word longer than the line', () => {
    // 100 px of 5 px characters: 20 to a line.
    const widths = (text: string) => wrapped({ text }).lines.map((line) => line.width);
    expect(widths('one two three four five six seven')).toEqual([90, 70]);
    expect(widths('x'.repeat(45))).toEqual([100, 100, 25]);
  });

  it('gives one empty line for no text', () => {
    const node = wrapped({ text: '' });
    expect(node.wrap).toBe(true);
    expect(node.lines).toEqual([{ x: 0, y: 0, width: 0, height: 10 }]);
  });

  it('breaks a text without spaces (as CJK is) between characters', () => {
    const text = Array.from({ length: 45 }, (_, i) => '日本語'[i % 3]).join('');
    expect(wrapped({ text }).lines.map((line) => line.width)).toEqual([100, 100, 25]);
  });

  it('places the block of lines by the alignment and valign', () => {
    // Three lines, 100, 100 and 25 wide: the block is 100 wide and 30 high in a 100×40 box.
    const text = 'x'.repeat(45);
    const at = (align: string, valign: string) =>
      wrapped({ text, align, valign }).lines.map((l) => [l.x, l.y]);
    expect(at('left', 'top')).toEqual([
      [0, 0],
      [0, 10],
      [0, 20],
    ]);
    expect(at('right', 'top')).toEqual([
      [0, 0],
      [0, 10],
      [75, 20],
    ]);
    expect(at('center', 'middle')).toEqual([
      [0, 5],
      [0, 15],
      [37.5, 25],
    ]);
    expect(at('left', 'bottom')).toEqual([
      [0, 10],
      [0, 20],
      [0, 30],
    ]);
    // The first line's baseline is at the box's bottom edge: the line is its ascent above it.
    expect(at('left', 'baseline')).toEqual([
      [0, 32],
      [0, 42],
      [0, 52],
    ]);
  });

  it.each([
    ['left', 'top', 0, 0],
    ['left', 'middle', 0, 5],
    ['left', 'bottom', 0, 10],
    ['left', 'baseline', 0, 32],
    ['center', 'top', 37.5, 0],
    ['center', 'middle', 37.5, 5],
    ['center', 'bottom', 37.5, 10],
    ['center', 'baseline', 37.5, 32],
    ['right', 'top', 75, 0],
    ['right', 'middle', 75, 5],
    ['right', 'bottom', 75, 10],
    ['right', 'baseline', 75, 32],
  ])('puts a %s %s text where its alignment says', (align, valign, shortX, firstY) => {
    // Lines of 100, 100 and 25: the shortest is at the side, the first line at the vertical place.
    const { lines } = wrapped({ text: 'x'.repeat(45), align, valign });
    expect(lines.map((line) => line.x)).toEqual([0, 0, shortX]);
    expect(lines.map((line) => line.y)).toEqual([firstY, firstY + 10, firstY + 20]);
  });

  it('places the block by its widest line when that is narrower than the box', () => {
    const node = wrapped(
      { text: 'abcd efgh', align: 'right', valign: 'top' },
      { width: 100, height: 20 },
    );
    // Both words fit the line: one line of 9 characters, 45 wide, at the right edge.
    expect(node.lines).toEqual([{ x: 55, y: 0, width: 45, height: 10 }]);
  });

  it('cuts the text at 2,000 characters, and a text that does not wrap at 200', () => {
    const params = [
      { key: 't', kind: 'template', label: 'T', default: 'a', maxLength: 2000, purpose: 'scene' },
    ];
    const cut = (wrap: boolean) =>
      only(
        frameOf(
          packWith({
            params,
            root: [{ type: 'text', text: '{var(--t)}', wrap, width: 100, height: 10 }],
          }),
          { params: { t: 'x'.repeat(2500) } },
        ),
        'text',
      );
    expect(cut(true).text).toHaveLength(2000);
    const plain = cut(false);
    expect(plain.text).toHaveLength(200);
    expect(plain.lines).toEqual([]);
  });

  it('cuts by characters, never in the middle of a pair', () => {
    const params = [
      { key: 't', kind: 'template', label: 'T', default: 'a', maxLength: 2000, purpose: 'scene' },
    ];
    const cut = (wrap: boolean, text: string) =>
      only(
        frameOf(
          packWith({
            params,
            root: [{ type: 'text', text: '{var(--t)}', wrap, width: 100, height: 10 }],
          }),
          { params: { t: text } },
        ),
        'text',
      ).text;
    // A letter outside the basic plane is one character: 2,000 of them are kept whole.
    const pairs = '\u{1d4d0}'.repeat(2100);
    expect(Array.from(cut(true, pairs))).toHaveLength(2000);
    expect(cut(true, pairs)).toBe('\u{1d4d0}'.repeat(2000));
    expect(cut(false, `x${pairs}`)).toBe(`x${'\u{1d4d0}'.repeat(199)}`);
    // The cut falls between two units of a pair when the text is counted in units.
    const shifted = `x${pairs}`;
    expect(Array.from(cut(true, shifted))).toHaveLength(2000);
    expect(cut(true, shifted)).not.toMatch(/[\ud800-\udbff]$/);
  });

  it('measures at the width of the box, at least 1', () => {
    expect(wrapped({ text: 'abc', width: 'box.width * 0' }).lines.length).toBeGreaterThan(1);
  });
});

describe('a balanced text that wraps', () => {
  const text = 'aaaa bbbb cccc dddd ee';
  const widths = (frame: TextFrame): number[] => frame.lines.map((line) => line.width);

  it('is broken at the narrowest width that gives no more lines', () => {
    // 5 px a character: greedy, four words fill 100 px and one stands alone.
    expect(widths(wrapped({ text }))).toEqual([95, 10]);
    expect(widths(wrapped({ text, balance: true }))).toEqual([45, 60]);
  });

  it('keeps its anchor: the box is as much narrower on both sides of a centred text', () => {
    const frame = wrapped({ text, balance: true, align: 'center', x: 20 });
    expect(frame.x + frame.width / 2).toBeCloseTo(70, 0);
    expect(frame.width).toBeLessThan(100);
  });

  it('is left as it is when it fits on one line', () => {
    const frame = wrapped({ text: 'aaaa', balance: true });
    expect(frame.width).toBe(100);
    expect(widths(frame)).toEqual([20]);
  });

  it('is a switch of a text that wraps', () => {
    const node = { type: 'text', text: 'a', balance: true };
    expect(problems([node], undefined, STYLE_PACK_FORMAT_VERSION)).toEqual([
      'root[0].balance: cannot be used unless the text wraps',
    ]);
    expect(problems([{ ...node, wrap: true, width: 9 }])).toEqual([
      'root[0].balance: needs formatVersion 6 or later (this pack says 1)',
    ]);
  });
});
