/**
 * `textEdge: "cap"`: a one-line text is placed by its capital letters (from their top to the
 * baseline) instead of the font's own box, and its ink is centred across its width. Any pack of
 * format version 3 or later may use it.
 */
import { describe, expect, it } from 'vitest';
import { capEdgeOf, textHeight } from '../src/style-packs/run/text-lines.ts';
import { nodeBox } from '../src/style-packs/run/frame-fit.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { MEASURER, frameOf, only } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A pack of anyone, of the version that has `textEdge`. */
function packJson(root: unknown[], extra: Json = {}): Json {
  return { ...minimalPack(), formatVersion: 3, id: 'test:score.run', root, ...extra };
}

function soundPack(root: unknown[], extra: Json = {}): StylePackManifest {
  const result = validateStylePack(packJson(root, extra), ['style.json']);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

/** The fixed-width measurer's font (ascent 0.8, descent 0.2, capitals 0.7) with 0.1 and 0.3 of the size of room either side of the ink. */
const BEARINGS: TextMeasurer = {
  measure: (run) => ({
    ...MEASURER.measure(run),
    leftBearing: run.size * 0.1,
    rightBearing: run.size * 0.3,
  }),
};

/** The frame of a text of 10 px: a character is 5 px wide, the ascent 8, the descent 2, a capital 7. */
function shown(node: Json, text = 'ABCD', measurer?: TextMeasurer): TextFrame {
  const manifest = soundPack([{ type: 'text', text, size: 10, ...node }]);
  return only(frameOf(manifest, measurer === undefined ? {} : { measurer }), 'text');
}

describe('the cap edge of a text', () => {
  const font = { ascent: 8, descent: 2, capHeight: 7, leftBearing: 1, rightBearing: 3 };

  it('moves the glyphs down by where the baseline is in the cap box less where it is in the font box', () => {
    // The font box is 8 above the baseline and 2 below, the cap box 7 above and 0 below.
    expect(capEdgeOf(font, 'top')).toEqual({ height: 7, shiftX: 1, shiftY: -1 });
    // Middle: the font box's middle is 3 above the baseline, the cap box's 3.5.
    expect(capEdgeOf(font, 'middle')).toEqual({ height: 7, shiftX: 1, shiftY: 0.5 });
    expect(capEdgeOf(font, 'bottom')).toEqual({ height: 7, shiftX: 1, shiftY: 2 });
    expect(capEdgeOf(font, 'baseline')).toEqual({ height: 7, shiftX: 1, shiftY: 0 });
  });

  it('moves the ink right by half what the right bearing has over the left', () => {
    expect(capEdgeOf({ ...font, leftBearing: 3, rightBearing: 1 }, 'top').shiftX).toBe(-1);
    expect(capEdgeOf({ ...font, leftBearing: 2, rightBearing: 2 }, 'top').shiftX).toBe(0);
    // Ink that reaches out of the box (a negative bearing) counts the same.
    expect(capEdgeOf({ ...font, leftBearing: -1, rightBearing: 1 }, 'top').shiftX).toBe(1);
  });

  it('is as high as a capital, or as the font where there is none', () => {
    expect(textHeight({ ascent: 8, descent: 2 })).toBe(10);
    expect(textHeight({ ascent: 8, descent: 2, capEdge: capEdgeOf(font, 'top') })).toBe(7);
  });
});

describe('a text with textEdge cap', () => {
  it('has the box of its capitals, held by its valign (a middle or a baseline)', () => {
    // At y 50: the capitals are 7 high; the font's box is 10 high.
    const middle = shown({ y: 50, valign: 'middle', textEdge: 'cap' });
    expect(middle.capEdge).toEqual({ height: 7, shiftX: 0, shiftY: 0.5 });
    expect(nodeBox(middle)).toMatchObject({ y: 46.5, height: 7 });
    expect(nodeBox(shown({ y: 50, valign: 'middle' }))).toMatchObject({ y: 45, height: 10 });
    // A baseline is where it was: the capitals stand on it.
    expect(nodeBox(shown({ y: 50, valign: 'baseline', textEdge: 'cap' }))).toMatchObject({
      y: 43,
      height: 7,
    });
    expect(nodeBox(shown({ y: 50, valign: 'baseline' }))).toMatchObject({ y: 42, height: 10 });
  });

  it('is the font’s own where textEdge is font or left out', () => {
    expect(shown({ textEdge: 'font' }).capEdge).toBeUndefined();
    expect(shown({}).capEdge).toBeUndefined();
  });

  it('centres its ink across its width by the bearings the measurer found', () => {
    // 1 px of room at the left and 3 at the right: the ink is 1 px left of the middle.
    const frame = shown({ valign: 'middle', textEdge: 'cap' }, 'ABCD', BEARINGS);
    expect(frame.capEdge).toEqual({ height: 7, shiftX: 1, shiftY: 0.5 });
    // The box it takes in a row is still the advance: the text's width is unchanged.
    expect(frame.textWidth).toBe(20);
    expect(nodeBox(frame)).toMatchObject({ x: 0, width: 20 });
  });

  it('is squeezed with the text: in width only its bearings, in both its height too', () => {
    // 20 px shrunk to a maxWidth of 5: a quarter.
    const across = shown({ maxWidth: 5, valign: 'middle', textEdge: 'cap' }, 'ABCD', BEARINGS);
    expect(across.shrink).toBe(0.25);
    expect(across.capEdge).toEqual({ height: 7, shiftX: 0.25, shiftY: 0.5 });
    const both = shown(
      { maxWidth: 5, shrink: 'both', valign: 'middle', textEdge: 'cap' },
      'ABCD',
      BEARINGS,
    );
    // The capitals are 1.75 high, the ascent 2 and the descent 0.5 there.
    expect(both.capEdge).toEqual({ height: 1.75, shiftX: 0.25, shiftY: 0.125 });
  });

  it('keeps the plate where it is: centred on the text’s own middle', () => {
    const plate = { fill: '#000000', radius: 0, padding: [0, 0], height: 20 };
    const plain = shown({ y: 30, valign: 'middle', plate });
    const edged = shown({ y: 30, valign: 'middle', plate, textEdge: 'cap' }, 'ABCD', BEARINGS);
    expect(edged.plate).toEqual(plain.plate);
  });

  it('keeps the gradient over the glyphs where the edge moved them', () => {
    const colour = 'linear-gradient(90deg, #ffffff, #ff0000)';
    const plain = shown({ valign: 'middle', colour });
    const edged = shown({ valign: 'middle', colour, textEdge: 'cap' });
    expect(edged.colourBox).toEqual({ ...plain.colourBox, y: plain.colourBox!.y + 0.5 });
  });

  it('can be switched on by an enum parameter', () => {
    const manifest = soundPack(
      [{ type: 'text', text: 'AB', size: 10, textEdge: 'var(--edge)', valign: 'middle' }],
      {
        params: [
          {
            key: 'edge',
            kind: 'enum',
            label: 'Edge',
            default: 'font',
            choices: [
              { value: 'font', label: 'Font' },
              { value: 'cap', label: 'Cap' },
            ],
          },
        ],
      },
    );
    const edge = (value: string): TextFrame['capEdge'] =>
      only(frameOf(manifest, { params: { edge: value } }), 'text').capEdge;
    expect(edge('font')).toBeUndefined();
    expect(edge('cap')).toBeDefined();
  });
});

describe('textEdge in a pack', () => {
  function problems(node: Json, extra: Json = {}, options: { allowBuiltin?: boolean } = {}) {
    const json = packJson([{ type: 'text', text: 'a', ...node }], extra);
    const result = validateStylePack(json, ['style.json'], options);
    return result.ok ? [] : result.errors.map(formatStylePackError);
  }

  it('is accepted in a pack of anyone', () => {
    expect(problems({ valign: 'middle', textEdge: 'cap' })).toEqual([]);
    expect(problems({ textEdge: 'font' })).toEqual([]);
  });

  it('is checked the same in one of the application’s own packs', () => {
    const own = { id: 'builtin:score.run' };
    const open = { allowBuiltin: true };
    expect(problems({ valign: 'middle', textEdge: 'cap' }, own, open)).toEqual([]);
    expect(problems({ textEdge: 'cap' }, own, open)).toEqual(problems({ textEdge: 'cap' }));
    expect(problems({ textEdge: 'cap' }, own, open)).toHaveLength(1);
    // The version counts for those too.
    expect(problems({ textEdge: 'font' }, { ...own, formatVersion: 2 }, open)).toEqual([
      'root[0].textEdge: needs formatVersion 3 or later (this pack says 2)',
    ]);
  });

  it('is refused cap for a text that wraps', () => {
    const wrapped = { wrap: true, width: 40 };
    expect(problems({ ...wrapped, valign: 'middle', textEdge: 'cap' })).toEqual([
      "root[0].textEdge: cannot be cap when the text wraps: the lines of a wrapped text are set by the font's own box",
    ]);
    expect(problems({ ...wrapped, textEdge: 'font' })).toEqual([]);
    expect(problems({ wrap: false, valign: 'middle', textEdge: 'cap' })).toEqual([]);
  });

  it('is refused cap unless the text is held by its middle or its baseline', () => {
    const refused = [
      "root[0].textEdge: cannot be cap unless valign is middle or baseline: a plate is set by the font's own box and would leave the glyphs",
    ];
    for (const valign of ['top', 'bottom']) {
      expect(problems({ valign, textEdge: 'cap' })).toEqual(refused);
      expect(problems({ valign, textEdge: 'font' })).toEqual([]);
    }
    // A text with no valign is held by its top.
    expect(problems({ textEdge: 'cap' })).toEqual(refused);
    for (const valign of ['middle', 'baseline']) {
      expect(problems({ valign, textEdge: 'cap' })).toEqual([]);
    }
  });

  it('is refused cap where an enum parameter could make either hold the text by its top', () => {
    const choices = (values: string[]) =>
      values.map((value) => ({ value, label: value.toUpperCase() }));
    const check = (edge: string, valign: string, holds: string[]): string[] =>
      problems(
        { valign, textEdge: edge },
        {
          params: [
            {
              key: 'edge',
              kind: 'enum',
              label: 'Edge',
              default: 'font',
              choices: choices(['font', 'cap']),
            },
            {
              key: 'hold',
              kind: 'enum',
              label: 'Hold',
              default: holds[0],
              choices: choices(holds),
            },
          ],
        },
      );
    const refused = [expect.stringContaining('cannot be cap unless valign is')];
    expect(check('cap', 'var(--hold)', ['middle', 'top'])).toEqual(refused);
    expect(check('var(--edge)', 'top', ['middle', 'baseline'])).toEqual(refused);
    expect(check('var(--edge)', 'var(--hold)', ['middle', 'bottom'])).toEqual(refused);
    expect(check('cap', 'var(--hold)', ['middle', 'baseline'])).toEqual([]);
    // Never cap: the valign does not matter.
    expect(check('font', 'var(--hold)', ['top', 'bottom'])).toEqual([]);
  });

  it('is one of its keywords', () => {
    expect(problems({ textEdge: 'ink' })).toEqual([
      'root[0].textEdge: must be one of font, cap, or var(--key) of an enum parameter',
    ]);
  });

  it('is not a property of the other nodes', () => {
    const json = packJson([{ type: 'rect', textEdge: 'cap' }]);
    expect(validateStylePack(json, ['style.json']).ok).toBe(false);
  });
});
