/**
 * Fitting a group to what is in it: the content box, a group that hugs its children (with a
 * backdrop written as shares of its box), centring that keeps the children's places relative to
 * each other, and `translate`, which changes how a node is drawn and nothing about layout.
 */
import { describe, expect, it } from 'vitest';
import {
  centreShift,
  contentBox,
  huggedBox,
  moved,
  nodeBox,
} from '../src/style-packs/run/frame-fit.ts';
import type { GroupFrame, RectFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

const rect = (
  x: number | string,
  y: number | string,
  width: number,
  height: number,
  more: Json = {},
): Json => ({
  type: 'rect',
  x,
  y,
  width,
  height,
  fill: '#ffffff',
  ...more,
});

/** The group a pack with one group in its root draws. */
function groupOf(group: Json, input = {}): GroupFrame {
  return only(frameOf(packWith({ root: [{ type: 'group', ...group }] }), input), 'group');
}

function problems(root: unknown[]): string[] {
  const result = validateStylePack({ ...minimalPack(), root }, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the content box of a list of nodes', () => {
  it('holds every node a rectangle, an image or a polygon with a size covers', () => {
    const group = groupOf({
      children: [rect(20, 30, 30, 20), rect(60, 40, 20, 10)],
    });
    expect(contentBox(group.children)).toEqual({ x: 20, y: 30, width: 60, height: 20 });
  });

  it('is null for nothing, and leaves out the nodes that are not drawn', () => {
    expect(contentBox([])).toBeNull();
    const group = groupOf({
      children: [
        rect(20, 30, 30, 20),
        // Not drawn: switched off, or a property with no value.
        rect(500, 500, 30, 20, { visible: false }),
        rect(900, 900, 30, 20, { opacity: 'hp' }),
        { type: 'text', text: '{combo}', x: 700, y: 700 },
      ],
    });
    expect(group.children).toHaveLength(1);
    expect(contentBox(group.children)).toEqual({ x: 20, y: 30, width: 30, height: 20 });
  });

  it('counts a node that has opacity 0, which is drawn though it cannot be seen', () => {
    const group = groupOf({ children: [rect(0, 0, 10, 10), rect(90, 0, 10, 10, { opacity: 0 })] });
    expect(contentBox(group.children)).toEqual({ x: 0, y: 0, width: 100, height: 10 });
  });

  it('ignores translate, scale and rotate', () => {
    const group = groupOf({
      children: [
        rect(10, 10, 20, 20, { translate: [100, 100], scale: 3, rotate: 45 }),
        rect(40, 10, 20, 20),
      ],
    });
    expect(contentBox(group.children)).toEqual({ x: 10, y: 10, width: 50, height: 20 });
  });

  it('is what the children of a group cover, moved by the group, whatever size the group has', () => {
    const outer = groupOf({
      children: [
        {
          type: 'group',
          x: 100,
          y: 200,
          width: 999,
          height: 999,
          children: [rect(5, 6, 10, 10), rect(20, 20, 10, 10)],
        },
      ],
    });
    expect(contentBox(outer.children)).toEqual({ x: 105, y: 206, width: 25, height: 24 });
  });

  it('takes a group with no children, or none drawn, to hold nothing', () => {
    const outer = groupOf({
      children: [
        { type: 'group', x: 50, y: 50, width: 80, height: 80, children: [] },
        { type: 'group', children: [rect(0, 0, 1, 1, { visible: false })] },
        rect(1, 2, 3, 4),
      ],
    });
    expect(contentBox(outer.children)).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });

  it('takes the items of a repeat together', () => {
    const manifest = packWith({
      root: [
        {
          type: 'group',
          children: [
            {
              type: 'repeat',
              count: 4,
              max: 4,
              item: rect('index * 25', 'index * 10', 10, 10),
            },
          ],
        },
      ],
    });
    const group = only(frameOf(manifest), 'group');
    expect(contentBox(group.children)).toEqual({ x: 0, y: 0, width: 85, height: 40 });
  });

  it('takes a polygon without a size by its points', () => {
    const group = groupOf({
      children: [
        {
          type: 'polygon',
          x: 10,
          y: 20,
          points: [
            [0, 5],
            [30, 5],
            [15, 25],
          ],
          fill: '#ffffff',
        },
      ],
    });
    expect(contentBox(group.children)).toEqual({ x: 10, y: 25, width: 30, height: 20 });
  });
});

describe('the box of a text', () => {
  /** The box of a text of 10 px (4 characters are 20 px wide and 10 px high, the baseline 8 down). */
  function box(text: Json): ReturnType<typeof nodeBox> {
    const group = groupOf({ children: [{ type: 'text', text: 'abcd', size: 10, ...text }] });
    return nodeBox(group.children[0]!);
  }

  it('is the size of the drawn text, held at the node by its alignment, when it has no size', () => {
    expect(box({ x: 50, y: 30 })).toEqual({ x: 50, y: 30, width: 20, height: 10 });
    expect(box({ x: 50, y: 30, align: 'center' })).toEqual({ x: 40, y: 30, width: 20, height: 10 });
    expect(box({ x: 50, y: 30, align: 'right' })).toEqual({ x: 30, y: 30, width: 20, height: 10 });
  });

  it('hangs from its y by its valign', () => {
    expect(box({ y: 30, valign: 'middle' })).toMatchObject({ y: 25, height: 10 });
    expect(box({ y: 30, valign: 'bottom' })).toMatchObject({ y: 20, height: 10 });
    expect(box({ y: 30, valign: 'baseline' })).toMatchObject({ y: 22, height: 10 });
  });

  it('is the written box where there is one, whatever the text is', () => {
    expect(box({ x: 5, y: 6, width: 100, height: 40 })).toEqual({
      x: 5,
      y: 6,
      width: 100,
      height: 40,
    });
  });

  it('is as high as its lines when it wraps and has no height', () => {
    // 'abcd efgh' breaks into two lines of 4 characters (10 px each) at a width of 20.
    const wrapped = box({ text: 'abcd efgh', wrap: true, width: 20, y: 7 });
    expect(wrapped).toEqual({ x: 0, y: 7, width: 20, height: 20 });
  });

  it('is shrunk with the text when maxWidth shrinks it', () => {
    expect(box({ text: 'abcdefgh', maxWidth: 20, x: 0 })).toMatchObject({ width: 20 });
  });
});

describe('a group that hugs its children', () => {
  const hug = {
    x: 100,
    y: 50,
    hug: true,
    padding: [4, 6, 8, 10],
  };

  it('is the content box grown by the padding, and the children stay where they are', () => {
    const group = groupOf({
      ...hug,
      children: [rect(20, 30, 30, 20), rect(60, 40, 20, 10)],
    });
    expect(group).toMatchObject({ x: 110, y: 76, width: 76, height: 32, hugged: true });
    expect(group.children[0]).toMatchObject({ x: 10, y: 4 });
    expect(group.children[1]).toMatchObject({ x: 50, y: 14 });
    // As drawn the children are where they would be without the group's fitting.
    expect(group.x + group.children[0]!.x).toBe(120);
    expect(group.y + group.children[0]!.y).toBe(80);
  });

  it('sizes a backdrop of shares to the hugged box, and leaves it out of the content', () => {
    const group = groupOf({
      ...hug,
      children: [
        { type: 'rect', width: '100%', height: '100%', fill: '#000000' },
        rect(20, 30, 30, 20),
        rect(60, 40, 20, 10),
      ],
    });
    expect(group.children).toHaveLength(3);
    expect(group.children[0]).toMatchObject({ x: 0, y: 0, width: 76, height: 32 });
    expect(group).toMatchObject({ width: 76, height: 32 });
    expect(group.children[1]).toMatchObject({ x: 10, y: 4 });
  });

  it('counts the numbers of a child with one share from the padded box, not the content', () => {
    const group = groupOf({
      hug: true,
      padding: [0, 0, 0, 40],
      children: [
        { type: 'rect', x: 0, y: 0, width: 4, height: '100%', fill: '#ffffff' },
        rect(0, 0, 100, 20),
      ],
    });
    expect(group.children[0]).toMatchObject({ x: 0, height: 20 });
    expect(group.children[1]).toMatchObject({ x: 40 });
  });

  it('lets a backdrop have an animation and an offset of its own in shares', () => {
    const manifest = packWith({
      keyframes: { fade: { '0%': { opacity: 0 }, '100%': { opacity: 1 } } },
      root: [
        {
          type: 'group',
          hug: true,
          padding: [0, 0, 0, 0],
          children: [
            {
              type: 'rect',
              x: '10%',
              width: '80%',
              height: '100%',
              fill: '#000000',
              animations: [{ keyframes: 'fade', while: 'true', duration: 1000, easing: 'linear' }],
            },
            rect(0, 0, 100, 50),
          ],
        },
      ],
    });
    const group = only(frameOf(manifest, { time: 250 }), 'group');
    expect(group.children[0]).toMatchObject({ x: 10, y: 0, width: 80, height: 50, opacity: 0.25 });
  });

  it('keeps its written box when nothing in it can be measured', () => {
    const group = groupOf({
      hug: true,
      padding: [5, 5, 5, 5],
      width: 50,
      height: 20,
      children: [
        { type: 'rect', width: '100%', height: '100%', fill: '#000000' },
        rect(0, 0, 10, 10, { visible: false }),
      ],
    });
    expect(group).toMatchObject({ x: 0, y: 0, width: 50, height: 20, hugged: true });
    expect(group.children).toHaveLength(1);
    expect(group.children[0]).toMatchObject({ width: 50, height: 20 });
  });

  it('keeps its written box with no children at all, and a hug that is off is a plain group', () => {
    expect(groupOf({ hug: true, width: 30, height: 10, children: [] })).toMatchObject({
      width: 30,
      height: 10,
    });
    const off = groupOf({ hug: false, width: 30, height: 10, children: [rect(20, 20, 50, 50)] });
    expect(off).toMatchObject({ x: 0, y: 0, width: 30, height: 10 });
    expect(off.hugged).toBeUndefined();
  });

  it('takes the padding as 0 where it is not written, and from an expression', () => {
    const plain = groupOf({ hug: true, children: [rect(20, 30, 30, 20)] });
    expect(plain).toMatchObject({ x: 20, y: 30, width: 30, height: 20 });
    const computed = groupOf({
      hug: 'box.width > 10',
      padding: ['box.width / 100', 0, 0, 0],
      children: [rect(20, 30, 30, 20)],
    });
    expect(computed).toMatchObject({ y: 27, height: 23 });
  });

  it('does not count a text that has no characters, as it draws nothing', () => {
    const group = groupOf({
      ...hug,
      children: [
        rect(20, 30, 30, 20),
        // An optional label with nothing to say must not stretch the box out to its place.
        { type: 'text', text: '', x: 500, y: 400, size: 10 },
        { type: 'text', text: '', x: 0, y: 0, size: 10 },
      ],
    });
    expect(group.children).toHaveLength(3);
    expect(group).toMatchObject({ x: 110, y: 76, width: 46, height: 32 });
    const centred = groupOf({
      width: 100,
      centerX: true,
      children: [rect(0, 0, 20, 10), { type: 'text', text: '', x: 90, size: 10 }],
    });
    expect(centred.children[0]).toMatchObject({ x: 40 });
  });

  it('is never below 0 for a padding that is an expression', () => {
    const group = groupOf({
      hug: true,
      padding: ['box.width * 0 - 5', 'box.width * 0 - 5', 'box.width * 0 - 5', 'box.width * 0 - 5'],
      children: [rect(20, 30, 30, 20)],
    });
    expect(group).toMatchObject({ x: 20, y: 30, width: 30, height: 20 });
  });

  it('does not count translate, scale or rotate of the children, nor of itself', () => {
    const base = groupOf({ ...hug, children: [rect(20, 30, 30, 20), rect(60, 40, 20, 10)] });
    const moving = groupOf({
      ...hug,
      translate: [500, 500],
      scale: 2,
      rotate: 30,
      children: [
        rect(20, 30, 30, 20, { translate: [40, 40], scale: 4 }),
        rect(60, 40, 20, 10, { rotate: 90 }),
      ],
    });
    expect(moving).toMatchObject({ x: base.x, y: base.y, width: base.width, height: base.height });
    expect(moving.children[0]).toMatchObject({ x: 10, y: 4 });
  });

  it('turns and scales about the middle of the hugged box', () => {
    const group = groupOf({ ...hug, children: [rect(20, 30, 30, 20), rect(60, 40, 20, 10)] });
    expect([group.originX, group.originY]).toEqual([38, 16]);
    const anchored = groupOf({
      ...hug,
      origin: [0, '100%'],
      children: [rect(20, 30, 30, 20), rect(60, 40, 20, 10)],
    });
    expect([anchored.originX, anchored.originY]).toEqual([0, 32]);
  });

  it('is laid out in a parent with the size it hugs to', () => {
    const outer = groupOf({
      width: 300,
      layout: { direction: 'row', gap: 10 },
      children: [
        { type: 'group', hug: true, padding: [0, 5, 0, 5], children: [rect(0, 0, 40, 10)] },
        rect(0, 0, 20, 10),
      ],
    });
    expect(outer.children[0]).toMatchObject({ x: 0, width: 50, hugged: true });
    expect(outer.children[1]).toMatchObject({ x: 60 });
  });

  it('is measured as its own box by a group that hugs it', () => {
    const outer = groupOf({
      hug: true,
      children: [
        {
          type: 'group',
          hug: true,
          padding: [10, 10, 10, 10],
          x: 100,
          children: [rect(0, 0, 40, 10)],
        },
      ],
    });
    expect(outer).toMatchObject({ x: 90, y: -10, width: 60, height: 30 });
  });

  it('takes a backdrop of shares to be the hugged box when the group has a layout', () => {
    const group = groupOf({
      hug: true,
      padding: [2, 2, 2, 2],
      layout: { direction: 'row', gap: 10 },
      children: [
        { type: 'rect', width: '100%', height: '100%', fill: '#000000' },
        rect(0, 0, 20, 10),
        rect(0, 0, 20, 10),
      ],
    });
    // The backdrop is not a slot of the row: the two rectangles sit 10 apart.
    expect(group.children[1]).toMatchObject({ x: 2 });
    expect(group.children[2]).toMatchObject({ x: 32 });
    expect(group).toMatchObject({ width: 54, height: 14 });
  });
});

describe('a group that centres its children', () => {
  it('moves them together so that what they cover is in the middle of the box', () => {
    const group = groupOf({
      width: 200,
      height: 100,
      centerX: true,
      children: [rect(10, 5, 20, 10), rect(50, 30, 20, 10)],
    });
    // The children cover x 10–70 (the middle is 40), the box's middle is 100.
    expect(group.children[0]).toMatchObject({ x: 70, y: 5 });
    expect(group.children[1]).toMatchObject({ x: 110, y: 30 });
    expect(group).toMatchObject({ width: 200, height: 100 });
  });

  it('centres each axis on its own', () => {
    const group = groupOf({
      width: 200,
      height: 100,
      centerX: true,
      centerY: true,
      children: [rect(10, 5, 20, 10), rect(50, 30, 20, 10)],
    });
    // The children cover y 5–40 (the middle is 22.5), the box's middle is 50.
    expect(group.children[0]).toMatchObject({ x: 70, y: 32.5 });
    expect(group.children[1]).toMatchObject({ x: 110, y: 57.5 });
    const vertical = groupOf({
      width: 200,
      height: 100,
      centerY: true,
      children: [rect(10, 5, 20, 10)],
    });
    expect(vertical.children[0]).toMatchObject({ x: 10, y: 45 });
  });

  it('keeps the gaps between the children that a layout would close', () => {
    const centred = groupOf({
      width: 200,
      centerX: true,
      children: [rect(0, 0, 20, 10), rect(80, 0, 20, 10)],
    });
    expect(centred.children.map((child) => child.x)).toEqual([50, 130]);
    const laid = groupOf({
      width: 200,
      layout: { direction: 'row', gap: 0, align: 'center' },
      children: [rect(0, 0, 20, 10), rect(80, 0, 20, 10)],
    });
    expect(laid.children.map((child) => child.x)).toEqual([80, 100]);
  });

  it('leaves out the nodes that are not drawn, and a backdrop of shares', () => {
    const group = groupOf({
      width: 200,
      height: 100,
      centerX: true,
      children: [
        { type: 'rect', width: '100%', height: '100%', fill: '#000000' },
        rect(10, 0, 20, 10),
        rect(900, 0, 20, 10, { visible: false }),
      ],
    });
    expect(group.children[0]).toMatchObject({ x: 0, width: 200, height: 100 });
    expect(group.children[1]).toMatchObject({ x: 90 });
    expect(group.children).toHaveLength(2);
  });

  it('is not moved off by translate, which neither counts nor moves the centring', () => {
    const plain = groupOf({ width: 200, centerX: true, children: [rect(10, 0, 20, 10)] });
    const moving = groupOf({
      width: 200,
      centerX: true,
      children: [rect(10, 0, 20, 10, { translate: [60, 0] })],
    });
    expect(moving.children[0]).toMatchObject({ x: plain.children[0]!.x, translate: [60, 0] });
  });

  it('does nothing for a group without a drawn child', () => {
    const group = groupOf({ width: 200, centerX: true, centerY: true, children: [] });
    expect(group.children).toEqual([]);
  });

  it('takes an expression, and centres a text by the box it covers', () => {
    const group = groupOf({
      width: 200,
      centerX: 'box.width > 10',
      children: [{ type: 'text', text: 'abcd', size: 10, align: 'center', x: 0 }],
    });
    // The text covers −10…10 around its x; the box's middle is 100.
    expect(group.children[0]).toMatchObject({ x: 100 });
    const off = groupOf({ width: 200, centerX: false, children: [rect(10, 0, 20, 10)] });
    expect(off.children[0]).toMatchObject({ x: 10 });
  });

  it('centres in the hugged box when the group hugs too, with the padding unequal', () => {
    const group = groupOf({
      hug: true,
      padding: [0, 30, 0, 10],
      centerX: true,
      children: [rect(100, 0, 40, 10)],
    });
    // The box is 40 + 40 wide with the children 10 from the left: centring moves them 10 right.
    expect(group).toMatchObject({ width: 80 });
    expect(group.children[0]).toMatchObject({ x: 20 });
  });
});

describe('translate', () => {
  it('moves the drawing of a node and is left out when it is zero', () => {
    const manifest = packWith({
      root: [rect(10, 20, 30, 40, { translate: [7, -3] }), rect(0, 0, 5, 5, { translate: [0, 0] })],
    });
    const [moved, still] = frameOf(manifest) as RectFrame[];
    expect(moved).toMatchObject({ x: 10, y: 20, translate: [7, -3] });
    expect('translate' in still!).toBe(false);
  });

  it('does not change where a row puts the node, nor what the row is', () => {
    const row = (translate: number): GroupFrame =>
      groupOf({
        width: 100,
        layout: { direction: 'row', gap: 10, align: 'center' },
        children: [rect(0, 0, 20, 10, { translate: [translate, translate] }), rect(0, 0, 20, 10)],
      });
    const plain = row(0);
    const shifted = row(70);
    expect(shifted.children.map((child) => child.x)).toEqual(plain.children.map((c) => c.x));
    expect(shifted.children[0]).toMatchObject({ translate: [70, 70] });
  });

  it('takes expressions and glides in keyframes from the default of none', () => {
    const manifest = packWith({
      keyframes: { rise: { '0%': { translate: [0, 34] }, '100%': { translate: [0, 0] } } },
      root: [
        rect(0, 0, 10, 10, {
          animations: [{ keyframes: 'rise', while: 'true', duration: 1000, easing: 'linear' }],
        }),
        rect(0, 0, 10, 10, { translate: ['box.width / 10', 'box.height / 10'] }),
      ],
    });
    const [rising, computed] = frameOf(manifest, { time: 500 }) as RectFrame[];
    expect(rising!.translate).toEqual([0, 17]);
    expect(computed!.translate).toEqual([30, 8]);
  });
});

describe('the checks of translate and of the fitting of a group', () => {
  it('wants translate as two numbers', () => {
    expect(problems([rect(0, 0, 1, 1, { translate: [1, 2, 3] })])).toEqual([
      'root[0].translate: must be [x, y]',
    ]);
    expect(problems([rect(0, 0, 1, 1, { translate: 5 })])).toEqual([
      'root[0].translate: must be [x, y]',
    ]);
    expect(problems([rect(0, 0, 1, 1, { translate: ['#fff', 1] })])).toEqual([
      'root[0].translate[0]: is colour, where number is wanted',
    ]);
    expect(problems([rect(0, 0, 1, 1, { translate: ['hp * 10', 4] })])).toEqual([]);
  });

  it('has translate on every kind of node, and hug only on a group', () => {
    const moved = { translate: [1, 1] };
    expect(
      problems([
        { type: 'text', text: 'a', ...moved },
        { type: 'ellipse', ...moved },
        { type: 'group', children: [], ...moved },
        { type: 'repeat', count: 1, max: 1, item: { type: 'rect' }, ...moved },
      ]),
    ).toEqual([]);
    expect(problems([rect(0, 0, 1, 1, { hug: true })])).toEqual([
      'root[0].hug: is not a property of a rect node',
    ]);
    expect(problems([rect(0, 0, 1, 1, { centerX: true })])).toEqual([
      'root[0].centerX: is not a property of a rect node',
    ]);
  });

  it('wants hug, centerX and centerY as switches', () => {
    expect(problems([{ type: 'group', children: [], hug: 3 }])).toEqual([
      'root[0].hug: must be true or false or an expression',
    ]);
    expect(problems([{ type: 'group', children: [], centerY: 'hp' }])).toEqual([
      'root[0].centerY: is number, where boolean is wanted',
    ]);
    expect(problems([{ type: 'group', children: [], hug: 'hp > 0.5', centerX: true }])).toEqual([]);
  });

  it('wants the padding as four numbers none below 0, and only with hug', () => {
    expect(problems([{ type: 'group', children: [], hug: true, padding: [1, 2, 3] }])).toEqual([
      'root[0].padding: must be [top, right, bottom, left]',
    ]);
    expect(problems([{ type: 'group', children: [], hug: true, padding: 4 }])).toEqual([
      'root[0].padding: must be [top, right, bottom, left]',
    ]);
    expect(problems([{ type: 'group', children: [], hug: true, padding: [1, -2, 3, 4] }])).toEqual([
      'root[0].padding[1]: -2 is below 0',
    ]);
    expect(problems([{ type: 'group', children: [], padding: [1, 2, 3, 4] }])).toEqual([
      'root[0].padding: is only used with hug',
    ]);
    expect(
      problems([{ type: 'group', children: [], hug: true, padding: ['#fff', 0, 0, 0] }]),
    ).toEqual(['root[0].padding[0]: is colour, where number is wanted']);
  });
});

describe('the pure fitting functions', () => {
  it('grows a content box by the padding, top right bottom left', () => {
    const content = { x: 20, y: 30, width: 60, height: 30 };
    expect(huggedBox(content, [4, 6, 8, 10], { width: 1, height: 1 })).toEqual({
      x: 10,
      y: 26,
      width: 76,
      height: 42,
    });
    expect(huggedBox(null, [4, 6, 8, 10], { width: 50, height: 20 })).toEqual({
      x: 0,
      y: 0,
      width: 50,
      height: 20,
    });
  });

  it('shifts content to the middle of a length', () => {
    expect(centreShift(10, 70, 200)).toBe(60);
    expect(centreShift(100, 150, 200)).toBe(-25);
    expect(centreShift(0, 0, 0)).toBe(0);
  });

  it('takes the middle from the sum of the two edges, to the last bit', () => {
    // Content from 86.71428571428571 to 893.7142857142857: the middle taken as start + size / 2
    // would give 469.7857142857143, the sum of the edges halved 469.78571428571433.
    expect(centreShift(86.71428571428571, 893.7142857142857, 1920)).toBe(469.78571428571433);
    expect(centreShift(5.428571428571429, 3054.4285714285716, 1920)).toBe(-569.9285714285716);
  });

  it('moves a node, and gives the node itself when it does not move', () => {
    const node = only(frameOf(packWith({ root: [rect(5, 6, 1, 1)] })), 'rect') as RectFrame;
    expect(moved(node, 0, 0)).toBe(node);
    expect(moved(node, 2, -1)).toMatchObject({ x: 7, y: 5 });
  });

  it('keeps the frame of a text under a hugging group a text frame', () => {
    const group = groupOf({
      hug: true,
      children: [{ type: 'text', text: 'ab', size: 10, x: 30, y: 40 }],
    });
    const text = group.children[0] as TextFrame;
    expect(text).toMatchObject({ type: 'text', x: 0, y: 0 });
    expect(group).toMatchObject({ x: 30, y: 40, width: 10, height: 10 });
  });
});
