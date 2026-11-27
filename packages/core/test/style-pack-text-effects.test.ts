/**
 * The outline, the glow and the gradient colour of a text: what the frame says of each, what
 * does not change (the text's box and layout), the limits the validator holds them to, and that
 * a gradient colour is spread over the lines of the text as drawn.
 */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A text of 10 px: a character is 5 px wide, a line 10 px high. */
function textWith(node: Json, input: Parameters<typeof frameOf>[1] = {}): TextFrame {
  const manifest = packWith({ root: [{ type: 'text', text: 'abcd', size: 10, ...node }] });
  return only(frameOf(manifest, input), 'text');
}

function problems(node: Json): string[] {
  const result = validateStylePack(
    { ...minimalPack(), root: [{ type: 'text', text: 'abcd', ...node }] },
    ['style.json'],
  );
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 };

describe('the outline of a text', () => {
  it('is its width and colour, and changes nothing of the text’s box', () => {
    const plain = textWith({});
    const outlined = textWith({ outline: { width: 3, colour: '#ff0000' } });
    expect(outlined.outline).toEqual({ width: 3, colour: RED });
    expect(plain.outline).toBeUndefined();
    expect({ ...outlined, outline: undefined }).toEqual({ ...plain, outline: undefined });
  });

  it('is left out for no width or a width below 0 when drawn', () => {
    expect(textWith({ outline: { width: 0, colour: '#fff' } }).outline).toBeUndefined();
    expect(textWith({ outline: { width: '0 - 2', colour: '#fff' } }).outline).toBeUndefined();
  });

  it('takes the text out of the frame when its data is missing, as every property does', () => {
    for (const outline of [
      { width: 'null', colour: '#fff' },
      { width: 2, colour: 'null' },
    ]) {
      const manifest = packWith({ root: [{ type: 'text', text: 'abcd', outline }] });
      expect(frameOf(manifest)).toEqual([]);
    }
  });

  it('is held to 32 px when drawn, and refused above it when written out', () => {
    expect(textWith({ outline: { width: '40', colour: '#fff' } }).outline!.width).toBe(32);
    expect(problems({ outline: { width: 32, colour: '#fff' } })).toEqual([]);
    expect(problems({ outline: { width: 33, colour: '#fff' } })).toEqual([
      'root[0].outline.width: 33 is outside 0–32',
    ]);
    expect(problems({ outline: { colour: '#fff' } })).toEqual([
      'root[0].outline.width: is required',
    ]);
    expect(problems({ outline: { width: 2 } })).toEqual(['root[0].outline.colour: is required']);
    expect(problems({ outline: { width: 2, colour: '#fff', blur: 1 } })).toEqual([
      'root[0].outline.blur: is not a property of an outline',
    ]);
  });

  it('is read from an expression', () => {
    const manifest = packWith({
      params: [
        { key: 'w', label: 'Width', kind: 'number', default: 4, min: 0, max: 16, step: 1 },
        { key: 'c', label: 'Colour', kind: 'colour', default: '#010203' },
      ],
      root: [
        { type: 'text', text: 'abcd', outline: { width: 'var(--w) * 2', colour: 'var(--c)' } },
      ],
    });
    const outlined = only(
      frameOf(manifest, { params: { w: 4, c: { kind: 'colour', r: 1, g: 2, b: 3, a: 1 } } }),
      'text',
    );
    expect(outlined.outline).toMatchObject({ width: 8, colour: { r: 1, g: 2, b: 3 } });
  });
});

describe('the glow of a text', () => {
  const glow = (change: Json = {}): Json => ({ glow: { blur: 8, colour: '#00ff00', ...change } });

  it('has two layers unless it says another number', () => {
    expect(textWith(glow()).glow).toMatchObject({ blur: 8, strength: 2 });
    expect(textWith(glow({ strength: 1 })).glow!.strength).toBe(1);
    expect(textWith(glow({ strength: 3 })).glow!.strength).toBe(3);
  });

  it('holds the strength to a whole number of layers from 1 to 3 when drawn', () => {
    expect(textWith(glow({ strength: '9' })).glow!.strength).toBe(3);
    expect(textWith(glow({ strength: '0' })).glow!.strength).toBe(1);
    expect(textWith(glow({ strength: '2.6' })).glow!.strength).toBe(3);
    expect(textWith(glow({ strength: '1.4' })).glow!.strength).toBe(1);
  });

  it('is left out for no blur, and holds the blur to 64 px when drawn', () => {
    expect(textWith(glow({ blur: 0 })).glow).toBeUndefined();
    expect(textWith(glow({ blur: '90' })).glow!.blur).toBe(64);
  });

  it('is refused beyond its limits when written out', () => {
    expect(problems(glow({ blur: 64 }))).toEqual([]);
    expect(problems(glow({ blur: 65 }))).toEqual(['root[0].glow.blur: 65 is outside 0–64']);
    expect(problems(glow({ strength: 4 }))).toEqual(['root[0].glow.strength: 4 is outside 1–3']);
    expect(problems(glow({ strength: 1.5 }))).toEqual([
      'root[0].glow.strength: 1.5 is not a whole number of layers',
    ]);
    expect(problems(glow({ strength: 0 }))).toEqual(['root[0].glow.strength: 0 is outside 1–3']);
    expect(problems({ glow: { colour: '#fff' } })).toEqual(['root[0].glow.blur: is required']);
  });

  it('does not change the text’s box, and both effects may be on at once', () => {
    const plain = textWith({});
    const both = textWith({ ...glow(), outline: { width: 2, colour: '#fff' } });
    expect(both.glow).toBeDefined();
    expect(both.outline).toBeDefined();
    expect({ ...both, glow: undefined, outline: undefined }).toEqual({
      ...plain,
      glow: undefined,
      outline: undefined,
    });
  });
});

describe('the gradient colour of a text', () => {
  const GRADIENT = 'linear-gradient(90deg, #ffffff, #ff0000)';

  it('is spread over the box of the text’s line', () => {
    const frame = textWith({ colour: GRADIENT, x: 30, y: 40 });
    expect(frame.gradient).toMatchObject({ kind: 'gradient', angle: 90 });
    // The colour the text would have without it is the one it inherits.
    expect(frame.colour).toMatchObject({ kind: 'colour', r: 255, g: 255, b: 255 });
    // The text is 20 wide and 10 high from the node's own corner.
    expect(frame.colourBox).toEqual({ x: 0, y: 0, width: 20, height: 10 });
  });

  it('follows the alignment and the vertical alignment of the text', () => {
    expect(textWith({ colour: GRADIENT, align: 'center', width: 100 }).colourBox).toEqual({
      x: 40,
      y: 0,
      width: 20,
      height: 10,
    });
    expect(textWith({ colour: GRADIENT, align: 'right', width: 100 }).colourBox!.x).toBe(80);
    expect(textWith({ colour: GRADIENT, valign: 'bottom', height: 50 }).colourBox!.y).toBe(40);
  });

  it('is the union of the lines of a text that wraps', () => {
    const wrapped = textWith({
      colour: GRADIENT,
      text: 'abcd ef',
      wrap: true,
      width: 30,
      height: 40,
      align: 'right',
    });
    // Two lines, 20 and 10 wide, each 10 high, at the right of the box: the block is 20 wide
    // and 20 high, from the box's 10 to its 30.
    expect(wrapped.colourBox).toEqual({ x: 10, y: 0, width: 20, height: 20 });
  });

  it('is the text as drawn when it is squeezed to a maximum width', () => {
    expect(textWith({ colour: GRADIENT, maxWidth: 10 }).colourBox).toEqual({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
  });

  it('is inherited by the texts of a group, each over its own box', () => {
    const manifest = packWith({
      root: [
        {
          type: 'group',
          colour: GRADIENT,
          children: [
            { type: 'text', text: 'abcd', size: 10 },
            { type: 'text', text: 'ab', size: 10, colour: '#0000ff' },
          ],
        },
      ],
    });
    const { children } = only(frameOf(manifest), 'group');
    const [gradient, solid] = children as TextFrame[];
    expect(gradient!.gradient).toMatchObject({ kind: 'gradient', angle: 90 });
    expect(gradient!.colourBox).toEqual({ x: 0, y: 0, width: 20, height: 10 });
    // A plain colour written on a text replaces the gradient it inherits.
    expect(solid!.colour).toMatchObject({ kind: 'colour', b: 255 });
    expect(solid!.gradient).toBeUndefined();
    expect(solid!.colourBox).toBeUndefined();
  });

  it('is not there for a plain colour', () => {
    const frame = textWith({ colour: '#ff0000' });
    expect(frame.colour).toEqual(RED);
    expect(frame.gradient).toBeUndefined();
    expect(frame.colourBox).toBeUndefined();
  });

  it('is multiplied by the text’s tint, which the frame keeps apart', () => {
    expect(textWith({ colour: GRADIENT, tint: '#ffffff80' }).tint).toMatchObject({ a: 0x80 / 255 });
  });

  it('takes a radial gradient too', () => {
    const frame = textWith({ colour: 'radial-gradient(circle, #fff, #f00)' });
    expect(frame.gradient).toMatchObject({ kind: 'gradient', radial: true });
  });
});
