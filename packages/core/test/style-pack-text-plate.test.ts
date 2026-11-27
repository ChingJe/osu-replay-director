/**
 * The plate behind a text: it follows the text as drawn (its alignment, shrinking and lines),
 * is no wider than the node, and is held to what a plate can be by the validator.
 */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

const PLATE = { fill: '#102030', padding: [4, 2] };

/** A text of 10 px: a character is 5 px wide, a line 10 px high. */
function plated(node: Json, plate: Json = PLATE, theme = {}): TextFrame {
  const manifest = packWith({
    root: [{ type: 'text', text: 'abcd', size: 10, ...node, plate }],
  });
  return only(frameOf(manifest, { theme }), 'text');
}

function problems(root: unknown[]): string[] {
  const result = validateStylePack({ ...minimalPack(), root }, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the plate of a text', () => {
  it('is the text and its padding, round the text where it is drawn', () => {
    const { plate } = plated({ x: 30, y: 40 });
    // The text is 20 wide and 10 high from the node's own corner (0, 0).
    expect(plate).toMatchObject({ x: -4, y: -2, width: 28, height: 14, radius: 0, stroke: null });
    expect(plate!.fill).toMatchObject({ kind: 'colour', r: 0x10, g: 0x20, b: 0x30 });
  });

  it('follows the alignment of the text', () => {
    // Centred with no width, the text hangs 10 either side of the node's x.
    expect(plated({ align: 'center' }).plate).toMatchObject({ x: -14, width: 28 });
    // At the right of a box 100 wide the text is 80–100.
    expect(plated({ align: 'right', width: 100 }).plate).toMatchObject({ x: 76, width: 28 });
    expect(plated({ align: 'center', width: 100 }).plate).toMatchObject({ x: 36, width: 28 });
  });

  it('is centred up and down on the text, by the valign of the text', () => {
    expect(plated({ valign: 'middle', height: 100 }).plate).toMatchObject({ y: 43, height: 14 });
    expect(plated({ valign: 'bottom', height: 100 }).plate).toMatchObject({ y: 88, height: 14 });
    expect(plated({ valign: 'baseline', height: 100 }).plate).toMatchObject({ y: 90 });
    // At the baseline the text hangs from the bottom of the box by its ascent.
  });

  it('is no wider than the node when the node has a width', () => {
    const wide = plated({ text: 'abcdefgh', width: 50 }, { fill: '#fff', padding: [20, 0] });
    // 40 + 2 × 20 = 80 would be too wide: it is the node's 50, from the node's left edge, so
    // that it does not leave the node on one side.
    expect(wide.plate).toMatchObject({ x: 0, width: 50 });
    for (const align of ['center', 'right'] as const) {
      expect(
        plated({ text: 'abcdefgh', width: 50, align }, { fill: '#fff', padding: [20, 0] }).plate,
      ).toMatchObject({ x: 0, width: 50 });
    }
    const free = plated({ text: 'abcdefgh' }, { fill: '#fff', padding: [20, 0] });
    expect(free.plate).toMatchObject({ x: -20, width: 80 });
  });

  it('takes a height of its own, centred on the text', () => {
    const tall = plated({ height: 100, valign: 'middle' }, { fill: '#fff', height: 30 });
    expect(tall.plate).toMatchObject({ y: 35, height: 30, width: 20 });
  });

  it('holds the widest line of a text that wraps, and all its lines', () => {
    const lines = plated({ text: 'abcd efgh', wrap: true, width: 30, height: 40 });
    // Two lines of 20, 10 high each: 20 + 2 × 4 wide and 20 + 2 × 2 high.
    expect(lines.plate).toMatchObject({ x: -4, width: 28, y: -2, height: 24 });
    const short = plated({ text: 'abcd ef', wrap: true, width: 30, align: 'right', height: 40 });
    // The widest line is 20 wide whatever the other is: the plate is on the lines' block, at the
    // right of the box (10–30).
    expect(short.plate).toMatchObject({ x: 6, width: 28 });
    // A plate is never wider than the node, whose width the lines break at.
    expect(plated({ text: 'abcd efgh', wrap: true, width: 20 }).plate).toMatchObject({
      x: 0,
      width: 20,
    });
  });

  it('is shrunk with the text, in both directions or in width only', () => {
    const both = plated({ text: 'abcdefgh', maxWidth: 20, shrink: 'both' });
    expect(both.plate).toMatchObject({ x: -4, width: 28, y: -2, height: 9 });
    const squeezed = plated({ text: 'abcdefgh', maxWidth: 20 });
    expect(squeezed.plate).toMatchObject({ x: -4, width: 28, y: -2, height: 14 });
  });

  it('holds the corners to half the short side', () => {
    expect(plated({}, { fill: '#fff', padding: [4, 2], radius: 100 }).plate!.radius).toBe(7);
    expect(plated({}, { fill: '#fff', padding: [4, 2], radius: 3 }).plate!.radius).toBe(3);
    expect(plated({}, { fill: '#fff', radius: 'box.width' }).plate!.radius).toBe(5);
  });

  it('has a stroke and a gradient fill when it is given them', () => {
    const { plate } = plated(
      {},
      {
        fill: 'linear-gradient(90deg, #ffffff, #000000)',
        stroke: { width: 2, colour: '#ff0000' },
      },
    );
    expect(plate!.fill.kind).toBe('gradient');
    expect(plate!.stroke).toMatchObject({ width: 2 });
    expect(plate!.stroke!.colour).toMatchObject({ r: 255 });
  });

  it('is not in the frame without a plate, or for a text with nothing in it', () => {
    const manifest = packWith({ root: [{ type: 'text', text: 'abcd', size: 10 }] });
    expect('plate' in only(frameOf(manifest), 'text')).toBe(false);
    expect('plate' in plated({ text: '' })).toBe(false);
  });

  it('takes the text out of the frame when its fill has no value', () => {
    const manifest = packWith({
      root: [{ type: 'text', text: 'abcd', plate: { fill: 'theme.accent' } }],
    });
    expect(frameOf(manifest)).toEqual([]);
    expect(frameOf(manifest, { theme: { 'theme.accent': plated({}).plate!.fill } })).toHaveLength(
      1,
    );
  });

  it('takes its numbers from expressions', () => {
    const { plate } = plated(
      {},
      { fill: '#fff', padding: ['box.width / 100', 0], height: 'box.height / 8' },
    );
    expect(plate).toMatchObject({ width: 26, height: 10 });
  });
});

describe('the checks of a plate', () => {
  const text = (plate: unknown): unknown[] => [{ type: 'text', text: 'a', plate }];

  it('wants an object with a fill', () => {
    expect(problems(text(3))).toEqual(['root[0].plate: must be an object']);
    expect(problems(text({}))).toEqual(['root[0].plate.fill: is required']);
    expect(problems(text({ fill: '#fff' }))).toEqual([]);
    expect(problems(text({ fill: 'linear-gradient(0deg, #fff, #000)' }))).toEqual([]);
    expect(problems(text({ fill: 'hp' }))).toEqual([
      'root[0].plate.fill: is number, where a colour or gradient is wanted',
    ]);
  });

  it('knows only fill, stroke, radius, padding and height', () => {
    expect(problems(text({ fill: '#fff', shadow: {} }))).toEqual([
      'root[0].plate.shadow: is not a property of a plate',
    ]);
  });

  it('wants the stroke as a width and a colour', () => {
    expect(problems(text({ fill: '#fff', stroke: { width: 1, colour: '#000' } }))).toEqual([]);
    expect(problems(text({ fill: '#fff', stroke: { colour: '#000' } }))).toEqual([
      'root[0].plate.stroke.width: is required',
    ]);
    expect(problems(text({ fill: '#fff', stroke: 1 }))).toEqual([
      'root[0].plate.stroke: must be an object',
    ]);
  });

  it('holds a radius and a padding written out to 0 or more, and a height to above 0', () => {
    expect(problems(text({ fill: '#fff', radius: -1 }))).toEqual([
      'root[0].plate.radius: -1 is below 0',
    ]);
    expect(problems(text({ fill: '#fff', padding: [1, -2] }))).toEqual([
      'root[0].plate.padding[1]: -2 is below 0',
    ]);
    expect(problems(text({ fill: '#fff', padding: [1, 2, 3] }))).toEqual([
      'root[0].plate.padding: must be [x, y]',
    ]);
    expect(problems(text({ fill: '#fff', height: 0 }))).toEqual([
      'root[0].plate.height: must be larger than 0',
    ]);
    expect(
      problems(text({ fill: '#fff', radius: 'hp * 9', padding: [0, 'hp'], height: 'hp + 1' })),
    ).toEqual([]);
    expect(problems(text({ fill: '#fff', radius: '#fff' }))).toEqual([
      'root[0].plate.radius: is colour, where number is wanted',
    ]);
  });

  it('is a property of a text only', () => {
    expect(problems([{ type: 'rect', plate: { fill: '#fff' } }])).toEqual([
      'root[0].plate: is not a property of a rect node',
    ]);
  });
});
