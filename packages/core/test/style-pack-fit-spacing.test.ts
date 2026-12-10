/**
 * `fitSpacing`: a text that says which letter spacing its room was left for. At a spacing no wider
 * than that the text is drawn as if it had not said so; at a wider one it is laid out at
 * `fitSpacing` (so `maxWidth`, `shrink`, `minShrink` and `overflow` decide as they always do),
 * drawn with the real spacing, and made smaller as a whole to the width it had there.
 *
 * The fixed-width measurer used here makes a letter `size / 2 + letterSpacing` wide, so a text of
 * six letters of 20 px is 60 + 6 x spacing: 72 at a spacing of 2 and 96 at 6, a share of 0.75.
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

const FIT = 2;
/** Six letters of 20 px: 72 wide at the spacing `FIT`. */
const LABEL = 'ABCDEF';

function soundPack(node: Json, extra: Json = {}): StylePackManifest {
  const json = {
    ...minimalPack(),
    formatVersion: 3,
    id: 'test:score.run',
    box: { width: 400, height: 100, resize: 'scale' },
    root: [{ type: 'text', text: LABEL, x: 100, y: 40, size: 20, ...node }],
    ...extra,
  };
  const result = validateStylePack(json, ['style.json']);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

function shown(node: Json, extra: Json = {}, params: Record<string, number> = {}): TextFrame {
  return only(frameOf(soundPack(node, extra), { params }), 'text');
}

/** The text with the spacing `spacing`, and `fit` as its `fitSpacing` unless left out. */
const spaced = (spacing: number, fit: number | undefined, rest: Json = {}): Json => ({
  letterSpacing: spacing,
  ...(fit === undefined ? {} : { fitSpacing: fit }),
  ...rest,
});

/** The ways a text can be made to fit its box, each with the texts it is looked at in. */
const BOXES: [string, Json][] = [
  ['no box', {}],
  ['a width it squeezes to', { maxWidth: 60, shrink: 'x' }],
  ['a width it shrinks to', { maxWidth: 60, shrink: 'both' }],
  ['a width it shrinks to, to a least', { maxWidth: 60, shrink: 'both', minShrink: 0.9 }],
  [
    'a width it is cut to',
    { maxWidth: 50, shrink: 'both', minShrink: 0.8, overflow: 'ellipsis', text: 'ABCDEFGHIJ' },
  ],
  ['a plate', { maxWidth: 60, shrink: 'both', plate: { fill: '#336699', padding: [4, 3] } }],
];

describe('a text whose spacing is no wider than its fitSpacing', () => {
  for (const [name, rest] of BOXES) {
    for (const spacing of [-2, 0, FIT]) {
      it(`is the frame it is without fitSpacing (${name}, spacing ${spacing})`, () => {
        const without = shown(spaced(spacing, undefined, rest));
        const fitted = shown(spaced(spacing, FIT, rest));
        expect(fitted).toEqual(without);
        expect(fitted.fitScale).toBeUndefined();
        expect('fitScale' in fitted).toBe(false);
      });
    }
  }
});

describe('a text whose spacing is wider than its fitSpacing', () => {
  for (const [name, rest] of BOXES) {
    describe(name, () => {
      const wide = shown(spaced(6, FIT, rest));
      // The text laid out at its fitSpacing: what it is drawn as wide as.
      const room = shown(spaced(FIT, undefined, rest));
      // The text at the real spacing, which has nothing that fits it.
      const loose = shown(spaced(6, undefined, rest));

      it('is drawn as wide as at fitSpacing', () => {
        expect(wide.textWidth).toBeCloseTo(room.textWidth, 2);
      });

      it('draws the letters it draws at fitSpacing, with the spacing it has', () => {
        expect(wide.text).toBe(room.text);
        expect(wide.letterSpacing).toBe(6);
        expect(wide.shrink).toBeCloseTo(room.shrink, 9);
        expect(wide.shrinkBoth).toBe(room.shrinkBoth);
      });

      it('has the share of the two widths as its fitScale, and its measures shrink by it', () => {
        // The widths of the whole text, before `maxWidth` shrinks it.
        const atFit = (wide.text.length * 10 + wide.text.length * FIT) / 1;
        const atSpacing = wide.text.length * 10 + wide.text.length * 6;
        const scale = atFit / atSpacing;
        expect(wide.fitScale).toBeCloseTo(scale, 9);
        // What the text takes up as drawn: the font's measures, and with `both` the shrink too.
        const along = wide.shrinkBoth === true ? wide.shrink : 1;
        expect(wide.ascent).toBeCloseTo(16 * scale * along, 9);
        expect(wide.descent).toBeCloseTo(4 * scale * along, 9);
        expect(loose.fitScale).toBeUndefined();
      });

      it('has a plate as wide as it is at fitSpacing and as high as the shrunk text', () => {
        if (rest.plate === undefined) return;
        expect(wide.plate!.width).toBeCloseTo(room.plate!.width, 2);
        const drawnHeight = wide.ascent + wide.descent;
        // The line is 20 px high as the font's own box (ascent + descent), drawn at its scale.
        expect(wide.plate!.height).toBeCloseTo(drawnHeight + 2 * 3, 6);
        expect(wide.plate!.height).toBeLessThan(room.plate!.height + 1e-9);
      });
    });
  }

  it('keeps the squeeze of a text that is squeezed sideways as it is at fitSpacing', () => {
    const wide = shown(spaced(6, FIT, { maxWidth: 60, shrink: 'x' }));
    expect(wide.shrink).toBeCloseTo(60 / 72, 9);
    expect(wide.shrinkBoth).toBeUndefined();
    expect(wide.fitScale).toBeCloseTo(0.75, 9);
    expect(wide.textWidth).toBeCloseTo(60, 6);
  });

  it('cuts a text to the letters that fit at fitSpacing and no fewer', () => {
    const rest = { maxWidth: 50, shrink: 'both', minShrink: 0.8, overflow: 'ellipsis' };
    const long = 'ABCDEFGHIJKLMNOP';
    const wide = shown(spaced(10, FIT, { ...rest, text: long }));
    const room = shown(spaced(FIT, undefined, { ...rest, text: long }));
    expect(room.text.endsWith('…')).toBe(true);
    expect(wide.text).toBe(room.text);
    expect(wide.textWidth).toBeCloseTo(room.textWidth, 2);
    // The shrink is the one it has at fitSpacing, and it is not below the floor.
    expect(wide.shrink).toBeCloseTo(room.shrink, 9);
    expect(wide.shrink).toBeGreaterThanOrEqual(0.8);
  });

  it('is not made smaller than the share of the widths, however wide the spacing is', () => {
    // Letters of 10 px at a spacing of 10 px: twice what it was at 0, so a half of it.
    const wide = shown(spaced(10, 0, {}));
    expect(wide.fitScale).toBeCloseTo(0.5, 9);
  });
});

describe('the edge of the spacing a text fits', () => {
  it('is not made smaller at exactly its fitSpacing, and is by a hair more', () => {
    expect(shown(spaced(FIT, FIT)).fitScale).toBeUndefined();
    const above = shown(spaced(FIT + 0.001, FIT));
    expect(above.fitScale).toBeLessThan(1);
    expect(above.fitScale).toBeGreaterThan(0.999);
  });

  it('takes a negative fitSpacing as it is: the validator allows it and the layout compares it like any spacing', () => {
    expect(shown(spaced(-2, -2)).fitScale).toBeUndefined();
    expect(shown(spaced(-3, -2)).fitScale).toBeUndefined();
    // Letters of 10 px: 8 at a spacing of -2, 9 at -1.
    expect(shown(spaced(-1, -2)).fitScale).toBeCloseTo(8 / 9, 9);
  });
});

describe('where a fitted text is held', () => {
  const ALIGNS = ['left', 'center', 'right'] as const;
  const VALIGNS = ['top', 'middle', 'baseline', 'bottom'] as const;
  /** The x a text of the box 200 wide at x 100 is held by: its left edge, middle or right edge. */
  const HELD_X = { left: 100, center: 200, right: 300 } as const;

  const boxOf = (node: Json, change: (draft: StylePackManifest) => void = () => {}) => {
    const manifest = soundPack(node);
    change(manifest);
    const frame = frameOf(manifest);
    const found = checkTextBoxes(frame, { width: 400, height: 100 }).texts[0]!;
    return { text: only(frame, 'text'), box: found };
  };

  for (const align of ALIGNS) {
    for (const valign of VALIGNS) {
      it(`keeps the ${align} ${valign} anchor where it was`, () => {
        const node = { width: 200, align, valign, maxWidth: 150, shrink: 'both' };
        for (const [spacing, fit] of [
          [6, FIT],
          [6, undefined],
        ] as const) {
          const { box, text } = boxOf(spaced(spacing, fit, node));
          const left = box.x0;
          const right = box.x1;
          const across = align === 'left' ? left : align === 'center' ? (left + right) / 2 : right;
          expect(across).toBeCloseTo(HELD_X[align], 6);
          // The y 40 is where a text with no height holds the anchor of its valign.
          const down =
            valign === 'top'
              ? box.y0
              : valign === 'middle'
                ? (box.y0 + box.y1) / 2
                : valign === 'bottom'
                  ? box.y1
                  : box.y0 + text.ascent;
          expect(down).toBeCloseTo(40, 6);
        }
      });
    }
  }

  it('keeps a capital letter text where its cap edge says, at the middle and the baseline', () => {
    for (const valign of ['middle', 'baseline'] as const) {
      const plain = boxOf(spaced(6, undefined, { valign, textEdge: 'cap', align: 'center' }));
      const fitted = boxOf(spaced(6, FIT, { valign, textEdge: 'cap', align: 'center' }));
      const scale = fitted.text.fitScale!;
      // Capitals are 0.7 of the size; the box the checker gives is where the glyphs are, the cap edge's shift in it.
      const capTop = (found: typeof fitted, size: number): number =>
        found.box.y0 + found.text.ascent - 0.7 * size;
      const capBottom = (found: typeof fitted): number => found.box.y0 + found.text.ascent;
      const held = (found: typeof fitted, size: number): number =>
        valign === 'baseline' ? capBottom(found) : (capTop(found, size) + capBottom(found)) / 2;
      expect(held(plain, 20)).toBeCloseTo(40, 6);
      expect(held(fitted, 20 * scale)).toBeCloseTo(40, 6);
      expect(capBottom(fitted) - capTop(fitted, 20 * scale)).toBeCloseTo(0.7 * 20 * scale, 6);
      expect((fitted.box.x0 + fitted.box.x1) / 2).toBeCloseTo((plain.box.x0 + plain.box.x1) / 2, 6);
    }
  });

  it('keeps a capital letter text at the top where its cap edge puts it, if it is held there', () => {
    // The validator asks for a middle or a baseline; a frame made without it still holds the top.
    const top = (spacing: number, fit: number | undefined): number => {
      const { box, text } = boxOf(
        spaced(spacing, fit, { valign: 'middle', textEdge: 'cap' }),
        (manifest) => {
          (manifest.root[0] as unknown as Json).valign = 'top';
        },
      );
      return box.y0 + text.ascent - 0.7 * 20 * (text.fitScale ?? 1);
    };
    expect(top(6, FIT)).toBeCloseTo(40, 6);
    expect(top(6, undefined)).toBeCloseTo(40, 6);
  });
});

describe('what fitSpacing may be written as', () => {
  const PARAMS = [
    { key: 'fit', kind: 'number', label: 'Fit', default: 0.1, min: 0, max: 1, step: 0.01 },
  ];

  it('is a number of pixels, an amount in em, an expression or a number parameter', () => {
    const written: [string, Json | number | string, Json][] = [
      ['pixels', 2, {}],
      ['a number as text', '2', {}],
      ['em', '0.1em', {}],
      ['an expression', '0.1 * 20', {}],
      ['a parameter', 'var(--fit) * 20', { params: PARAMS }],
    ];
    for (const [name, value, extra] of written) {
      const wide = shown(spaced(6, undefined, { fitSpacing: value }), extra, { fit: 0.1 });
      expect(wide.fitScale, name).toBeCloseTo(0.75, 9);
    }
  });

  it('is read in em at the size of the text it is on', () => {
    const wide = shown(spaced(6, undefined, { size: 40, fitSpacing: '0.1em' }));
    // At 40 px: letters of 20 and a spacing of 4 against 6.
    expect(wide.fitScale).toBeCloseTo((20 + 4) / (20 + 6), 9);
  });

  it('is an em the spacing may be written in too', () => {
    const wide = shown({ letterSpacing: '0.3em', fitSpacing: '0.1em' });
    expect(wide.letterSpacing).toBeCloseTo(6, 9);
    expect(wide.fitScale).toBeCloseTo(0.75, 9);
  });

  it('is read from the spacing a text takes from the nodes above it', () => {
    const manifest = soundPack(
      {},
      {
        root: [
          {
            type: 'group',
            letterSpacing: 6,
            children: [{ type: 'text', text: LABEL, size: 20, fitSpacing: 2 }],
          },
        ],
      },
    );
    const [group] = frameOf(manifest);
    const text = (group as unknown as { children: TextFrame[] }).children[0]!;
    expect(text.letterSpacing).toBe(6);
    expect(text.fitScale).toBeCloseTo(0.75, 9);
  });
});

describe('a pack that writes fitSpacing', () => {
  const pack = (version: number, node: Json, extra: Json = {}): Json => ({
    ...minimalPack(),
    formatVersion: version,
    id: 'test:score.run',
    box: { width: 400, height: 100, resize: 'scale' },
    root: [{ type: 'text', text: 'a', size: 20, ...node }],
    ...extra,
  });
  const problems = (json: Json): string[] => {
    const result = validateStylePack(json, ['style.json']);
    return result.ok ? [] : result.errors.map(formatStylePackError);
  };
  const WRAP =
    'root[0].fitSpacing: cannot be used when the text wraps: its lines break at the spacing it is drawn with';

  it('is sound in version 3 in each way of writing it', () => {
    for (const value of [2, '0.1em', '0.1 * 20', 'var(--fit) * 20']) {
      const json = pack(
        3,
        { fitSpacing: value },
        {
          params: [
            { key: 'fit', kind: 'number', label: 'Fit', default: 0.1, min: 0, max: 1, step: 0.01 },
          ],
        },
      );
      expect(problems(json), String(value)).toEqual([]);
    }
  });

  it('is refused on a text that wraps, however the wrapping is written', () => {
    const params = [{ key: 'wide', kind: 'boolean', label: 'Wide', default: true }];
    const wraps: unknown[] = [true, 'var(--wide)', 'score > 1'];
    for (const wrap of wraps) {
      expect(
        problems(pack(3, { fitSpacing: 2, wrap, width: 100 }, { params })),
        String(wrap),
      ).toEqual([WRAP]);
    }
    expect(problems(pack(3, { fitSpacing: 2, wrap: false, width: 100 }))).toEqual([]);
  });

  it('is refused in version 1 and 2 with the one line that names version 3', () => {
    for (const version of [1, 2]) {
      expect(problems(pack(version, { fitSpacing: 2 })), `version ${version}`).toEqual([
        `root[0].fitSpacing: needs formatVersion 3 or later (this pack says ${version})`,
      ]);
      expect(problems(pack(version, { fitSpacing: 2, wrap: true, width: 100 }))).toEqual([
        `root[0].fitSpacing: needs formatVersion 3 or later (this pack says ${version})`,
      ]);
    }
  });

  it('is refused on anything but a text', () => {
    const lines = problems({
      ...pack(3, {}),
      root: [{ type: 'group', fitSpacing: 2, children: [] }],
    });
    expect(lines.join('\n')).toContain('fitSpacing');
  });

  it('needs a value that is a number', () => {
    expect(problems(pack(3, { fitSpacing: 'wide' })).join('\n')).toContain('root[0].fitSpacing');
    expect(problems(pack(3, { fitSpacing: true })).join('\n')).toContain('root[0].fitSpacing');
  });
});
