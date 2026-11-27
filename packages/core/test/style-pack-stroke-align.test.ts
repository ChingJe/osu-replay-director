/** Where the stroke of a rectangle, ellipse or image is drawn: inside the box, on its edge or outside. */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { EllipseFrame, ImageFrame, RectFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

const stroke = (align?: string): Json => ({
  width: 4,
  colour: '#ff0000',
  ...(align === undefined ? {} : { align }),
});

function problems(root: unknown[], params?: unknown[]): string[] {
  const result = validateStylePack({ ...minimalPack(), root, ...(params ? { params } : {}) }, [
    'style.json',
  ]);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the alignment of a stroke', () => {
  it('is inside the box by default and then left out of the frame', () => {
    const manifest = packWith({
      root: [
        { type: 'rect', width: 10, height: 10, stroke: stroke() },
        { type: 'rect', width: 10, height: 10, stroke: stroke('inside') },
      ],
    });
    for (const node of frameOf(manifest) as RectFrame[]) {
      expect(node.stroke).toMatchObject({ width: 4 });
      expect('align' in node.stroke!).toBe(false);
    }
  });

  it('is on the edge or outside the box of a rectangle, an ellipse and an image', () => {
    const manifest = packWith({
      root: [
        { type: 'rect', width: 10, height: 10, stroke: stroke('center') },
        { type: 'ellipse', width: 10, height: 10, stroke: stroke('outside') },
        {
          type: 'image',
          width: 10,
          height: 10,
          src: 'beatmap.background',
          stroke: stroke('center'),
        },
      ],
    });
    const background = { kind: 'image', source: 'beatmap', id: 'background' } as const;
    const [rect, ellipse, image] = frameOf(manifest, {
      values: { 'beatmap.background': background },
    }) as [RectFrame, EllipseFrame, ImageFrame];
    expect(rect.stroke!.align).toBe('center');
    expect(ellipse.stroke!.align).toBe('outside');
    expect(image.stroke!.align).toBe('center');
  });

  it('is laid by the renderer from the outline of the box inwards with inward', () => {
    const manifest = packWith({
      root: [{ type: 'rect', width: 10, height: 10, stroke: stroke('inward') }],
    });
    expect(only(frameOf(manifest), 'rect').stroke!.align).toBe('inward');
  });

  it('can come from an enum parameter', () => {
    const manifest = packWith({
      params: [
        {
          key: 'where',
          kind: 'enum',
          label: 'Stroke',
          default: 'inside',
          choices: [
            { value: 'inside', label: 'Inside' },
            { value: 'center', label: 'Centre' },
            { value: 'outside', label: 'Outside' },
          ],
        },
      ],
      root: [{ type: 'rect', width: 10, height: 10, stroke: stroke('var(--where)') }],
    });
    for (const where of ['center', 'outside'] as const) {
      const node = only(frameOf(manifest, { params: { where } }), 'rect');
      expect(node.stroke!.align).toBe(where);
    }
    expect(
      'align' in only(frameOf(manifest, { params: { where: 'inside' } }), 'rect').stroke!,
    ).toBe(false);
  });

  it('is not an alignment the frame knows when the value is none of the three', () => {
    // A parameter the pack does not declare as an enum cannot get here (see the checks); a value
    // of another kind at run time is read as the default.
    const manifest = packWith({
      root: [{ type: 'rect', width: 10, height: 10, stroke: stroke('var(--where)') }],
      params: [
        {
          key: 'where',
          kind: 'enum',
          label: 'Stroke',
          default: 'inside',
          choices: [
            { value: 'inside', label: 'Inside' },
            { value: 'center', label: 'Centre' },
          ],
        },
      ],
    });
    expect(
      'align' in only(frameOf(manifest, { params: { where: 'sideways' } }), 'rect').stroke!,
    ).toBe(false);
  });
});

describe('the checks of a stroke alignment', () => {
  it('takes the four keywords on a rectangle, an ellipse and an image', () => {
    for (const align of ['inside', 'center', 'outside', 'inward']) {
      expect(
        problems([
          { type: 'rect', stroke: stroke(align) },
          { type: 'ellipse', stroke: stroke(align) },
          { type: 'image', src: 'beatmap.background', stroke: stroke(align) },
        ]),
      ).toEqual([]);
    }
  });

  it('refuses any other value', () => {
    expect(problems([{ type: 'rect', stroke: stroke('middle') }])).toEqual([
      'root[0].stroke.align: must be one of inside, center, outside, inward, or var(--key) of an enum parameter',
    ]);
    expect(problems([{ type: 'rect', stroke: { ...stroke(), align: 1 } }])).toEqual([
      'root[0].stroke.align: must be one of inside, center, outside, inward, or var(--key) of an enum parameter',
    ]);
  });

  it('wants an enum parameter whose choices are all alignments', () => {
    const where = (choices: string[]): unknown[] => [
      {
        key: 'where',
        kind: 'enum',
        label: 'Stroke',
        default: choices[0],
        choices: choices.map((value) => ({ value, label: value })),
      },
    ];
    const root = [{ type: 'rect', stroke: stroke('var(--where)') }];
    expect(problems(root, where(['inside', 'outside']))).toEqual([]);
    expect(problems(root, where(['inside', 'above']))).toEqual([
      'root[0].stroke.align: reads an enum parameter with choices that are not keywords of strokeAlign: above (allowed: inside, center, outside, inward)',
    ]);
    expect(problems(root)).toEqual([
      'root[0].stroke.align: "where" is not an enum parameter of the pack',
    ]);
  });

  it('is not a property of the stroke of a polygon, a plate or an animation', () => {
    const points = [
      [0, 0],
      [1, 1],
    ];
    expect(problems([{ type: 'polygon', points, stroke: stroke('center') }])).toEqual([
      'root[0].stroke.align: is not a property of a stroke',
    ]);
    expect(
      problems([{ type: 'text', text: 'a', plate: { fill: '#fff', stroke: stroke('center') } }]),
    ).toEqual(['root[0].plate.stroke.align: is not a property of a stroke']);
    const pack = {
      ...minimalPack(),
      keyframes: { k: { '0%': { stroke: { colour: '#fff', align: 'center' } } } },
      root: [
        {
          type: 'rect',
          stroke: stroke(),
          animations: [{ keyframes: 'k', while: 'true', duration: 100 }],
        },
      ],
    };
    const result = validateStylePack(pack, ['style.json']);
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([
      'keyframes.k.0%.stroke.align: is not a property of a stroke',
    ]);
  });
});
