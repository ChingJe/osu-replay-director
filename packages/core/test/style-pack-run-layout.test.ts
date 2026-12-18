import { describe, expect, it } from 'vitest';
import type { GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

describe('the layout of a pack frame', () => {
  it('resolves boxes, percentages of the parent and shares of the box', () => {
    const manifest = packWith({
      box: { width: 200, height: 100, resize: 'scale' },
      root: [
        {
          type: 'group',
          x: 10,
          y: '50%',
          width: '50%',
          height: 40,
          children: [{ type: 'rect', x: '10%', width: '100%', height: '50%', fill: '#ffffff' }],
        },
      ],
    });
    const group = only(frameOf(manifest), 'group');
    expect(group).toMatchObject({ x: 10, y: 50, width: 100, height: 40 });
    expect(group.children[0]).toMatchObject({ x: 10, y: 0, width: 100, height: 20 });
  });

  it('insets and offsets by pixels as the check of a share inside an expression says to', () => {
    // A size: box.width less the inset at the root, passed on to a child as "100%". A place: the
    // share on a group, the pixels on its child.
    const manifest = packWith({
      box: { width: 300, height: 80, resize: 'scale' },
      root: [
        {
          type: 'group',
          x: 8,
          width: 'box.width - 16',
          height: 80,
          children: [{ type: 'rect', width: '100%', height: 10, fill: '#ffffff' }],
        },
        {
          type: 'group',
          x: '100%',
          children: [{ type: 'rect', x: -8, width: 8, height: 10, fill: '#ffffff' }],
        },
      ],
    });
    const [inset, offset] = frameOf(manifest) as GroupFrame[];
    expect(inset).toMatchObject({ x: 8, width: 284 });
    expect(inset!.children[0]).toMatchObject({ x: 0, width: 284 });
    expect(offset).toMatchObject({ x: 300 });
    expect(offset!.children[0]).toMatchObject({ x: -8 });
  });

  it('reads a share times a plain number as that part of the number', () => {
    const manifest = packWith({
      root: [{ type: 'rect', width: '50% * 300', height: '300 * 50%', fill: '#ffffff' }],
    });
    expect(only(frameOf(manifest), 'rect')).toMatchObject({ width: 150, height: 150 });
  });

  it('turns and scales about the origin, by default the middle of the box', () => {
    const manifest = packWith({
      root: [
        { type: 'rect', width: 20, height: 10, rotate: '-8deg', scale: [2, 3], fill: '#ffffff' },
        { type: 'rect', width: 20, height: 10, origin: [0, '100%'], fill: '#ffffff' },
      ],
    });
    const [first, second] = frameOf(manifest);
    expect(first).toMatchObject({ originX: 10, originY: 5, rotation: -8, scaleX: 2, scaleY: 3 });
    expect(second).toMatchObject({ originX: 0, originY: 10 });
  });

  it('clamps corner radii to half the short side', () => {
    const manifest = packWith({
      root: [{ type: 'rect', width: 100, height: 20, radius: 500, fill: '#ffffff' }],
    });
    expect(only(frameOf(manifest), 'rect').radius).toEqual([10, 10, 10, 10]);
  });

  it('inherits the text properties and passes opacity and visibility down', () => {
    const manifest = packWith({
      root: [
        {
          type: 'group',
          colour: '#ff0000',
          size: 30,
          weight: 700,
          children: [
            { type: 'text', text: 'a' },
            { type: 'text', text: 'b', size: 10, colour: '#00ff00' },
            { type: 'text', text: 'c', visible: false },
          ],
        },
      ],
    });
    const group = only(frameOf(manifest), 'group');
    const [a, b] = group.children as TextFrame[];
    expect(group.children).toHaveLength(2);
    expect(a).toMatchObject({ size: 30, weight: 700, colour: { r: 255, g: 0 } });
    expect(b).toMatchObject({ size: 10, weight: 700, colour: { r: 0, g: 255 } });
  });

  it('puts text by its alignment, and the baseline where valign says', () => {
    const manifest = packWith({
      root: [
        { type: 'text', text: 'abcd', size: 10, x: 100, y: 50, align: 'right', valign: 'baseline' },
        {
          type: 'text',
          text: 'abcd',
          size: 10,
          x: 100,
          y: 50,
          width: 40,
          height: 20,
          align: 'center',
          valign: 'middle',
        },
      ],
    });
    const [right, centre] = frameOf(manifest) as TextFrame[];
    // The text is 20 wide, 8 above the baseline and 2 below it; the view aligns it by these.
    expect(right).toMatchObject({
      x: 100,
      y: 50,
      align: 'right',
      valign: 'baseline',
      textWidth: 20,
      ascent: 8,
      descent: 2,
    });
    expect(centre).toMatchObject({
      x: 100,
      y: 50,
      width: 40,
      height: 20,
      align: 'center',
      valign: 'middle',
      textWidth: 20,
    });
  });

  it('shrinks text that is wider than maxWidth, without a line break', () => {
    const manifest = packWith({
      root: [{ type: 'text', text: 'abcdefghij', size: 10, maxWidth: 25 }],
    });
    const text = only(frameOf(manifest), 'text');
    expect(text.textWidth).toBeCloseTo(25);
    expect(text.shrink).toBeCloseTo(0.5);
  });

  it("carries a text's tint beside its colour, a colour of the text or none", () => {
    const manifest = packWith({
      root: [
        { type: 'text', text: 'a', colour: '#ffffff', tint: '#ff8000' },
        { type: 'text', text: 'b' },
      ],
    });
    const [tinted, plain] = frameOf(manifest) as TextFrame[];
    expect(tinted!.colour).toMatchObject({ r: 255, g: 255, b: 255 });
    expect(tinted!.tint).toMatchObject({ r: 255, g: 128, b: 0, a: 1 });
    expect(plain!.tint).toBeNull();
  });

  it('upper-cases text and counts letter spacing in ems', () => {
    const manifest = packWith({
      root: [{ type: 'text', text: 'abc', size: 10, uppercase: true, letterSpacing: '0.5em' }],
    });
    const text = only(frameOf(manifest), 'text');
    expect(text).toMatchObject({ text: 'ABC', letterSpacing: 5 });
  });

  it('starts, centres or ends a row in its group, from the group\u2019s own length', () => {
    const group = (align: string, width = 100) => ({
      type: 'group',
      width,
      layout: { direction: 'row', gap: 4, align },
      children: [
        { type: 'text', text: 'abcd', size: 10 },
        { type: 'rect', width: 6, height: 3, fill: '#ffffff' },
      ],
    });
    const manifest = packWith({
      root: [
        group('start'),
        group('center'),
        group('end'),
        // Longer than the group: it runs out of the group from the point it is aligned to.
        group('end', 20),
        {
          type: 'group',
          height: 50,
          layout: { direction: 'column', align: 'end' },
          children: [{ type: 'rect', width: 6, height: 10, fill: '#ffffff' }],
        },
      ],
    });
    const [start, centre, end, tight, column] = frameOf(manifest) as GroupFrame[];
    // The row is 20 + 4 + 6 = 30 px long.
    expect(start!.children.map((child) => child.x)).toEqual([0, 24]);
    expect(centre!.children.map((child) => child.x)).toEqual([35, 59]);
    expect(end!.children.map((child) => child.x)).toEqual([70, 94]);
    expect(tight!.children.map((child) => child.x)).toEqual([-10, 14]);
    expect(column!.children.map((child) => child.y)).toEqual([40]);
  });

  it('holds a text in a row by its alignment, at the start, middle or end of its slot', () => {
    const manifest = packWith({
      root: [
        {
          type: 'group',
          layout: { direction: 'row', gap: 4 },
          children: [
            { type: 'text', text: 'abcd', size: 10 },
            { type: 'text', text: 'abcd', size: 10, align: 'center' },
            { type: 'text', text: 'abcd', size: 10, align: 'right' },
          ],
        },
      ],
    });
    const [row] = frameOf(manifest) as GroupFrame[];
    // Each slot is 20 px: they start at 0, 24 and 48.
    expect(row!.children.map((child) => child.x)).toEqual([0, 34, 68]);
  });

  it('lays a row out along its main axis with the gap, a column the other way', () => {
    const manifest = packWith({
      root: [
        {
          type: 'group',
          layout: { direction: 'row', gap: 4 },
          children: [
            { type: 'text', text: 'abcd', size: 10 },
            { type: 'rect', width: 6, height: 3, y: 7, fill: '#ffffff' },
            { type: 'text', text: 'ab', size: 10 },
          ],
        },
        {
          type: 'group',
          layout: { direction: 'column', gap: 1 },
          children: [
            { type: 'text', text: 'abcd', size: 10 },
            { type: 'rect', width: 6, height: 3, x: 5, fill: '#ffffff' },
          ],
        },
      ],
    });
    const [row, column] = frameOf(manifest) as GroupFrame[];
    expect(row!.children.map((child) => child.x)).toEqual([0, 24, 34]);
    // The cross axis stays the child's own.
    expect(row!.children[1]!.y).toBe(7);
    expect(column!.children.map((child) => child.y)).toEqual([0, 11]);
    expect(column!.children[1]!.x).toBe(5);
  });

  it('repeats a node for each item of a list, oldest first, up to its max', () => {
    const items = [10, 20, 30].map((offset, index) => ({ offset, result: 300, fade: index / 4 }));
    const manifest = packWith(
      {
        root: [
          {
            type: 'repeat',
            each: 'hitError.marks',
            max: 2,
            item: {
              type: 'rect',
              x: 'item.offset + index',
              width: 'count',
              height: 2,
              fill: '#ffffff',
            },
          },
        ],
      },
      'hitError',
    );
    const group = only(frameOf(manifest, { values: { 'hitError.marks': items } }), 'group');
    expect(group.children).toMatchObject([
      { x: 10, width: 2 },
      { x: 21, width: 2 },
    ]);
    // A node made for an item of a list says which (the host picks rows of a list by it).
    expect(group.children.map((child) => child.item)).toEqual([items[0], items[1]]);
  });

  it('repeats a count of times and leaves out an item with a property that has no value', () => {
    const manifest = packWith({
      root: [
        {
          type: 'repeat',
          count: 'combo',
          max: 5,
          item: {
            type: 'rect',
            x: 'index * 10',
            width: 'index == 1 ? null : 4',
            height: 2,
            fill: '#ffffff',
          },
        },
      ],
    });
    const group = only(frameOf(manifest, { values: { combo: 9 } }), 'group');
    expect(group.children.map((child) => child.x)).toEqual([0, 20, 30, 40]);
    // A repeat of a count has no list: its nodes name no item.
    expect(group.children.map((child) => child.item)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('builds a polygon from a list of points and closes it as asked', () => {
    const manifest = packWith(
      {
        root: [
          {
            type: 'polygon',
            points: [
              [0, 0],
              ['2 * 5', 0],
              [0, 4],
            ],
            fill: '#ffffff',
          },
          {
            type: 'polygon',
            each: 'strains',
            pointX: 'item.x * 100',
            pointY: '50 - item.aim * 50',
            close: 'none',
            stroke: { width: 2, colour: '#ffffff' },
          },
        ],
      },
      'strainGraph',
    );
    const [fixed, graph] = frameOf(manifest, {
      values: {
        strains: [
          { x: 0, aim: 0, speed: 0 },
          { x: 1, aim: 1, speed: 1 },
        ],
      },
    });
    expect(fixed).toMatchObject({ points: [0, 0, 10, 0, 0, 4], closed: true });
    expect(graph).toMatchObject({ points: [0, 50, 100, 0], closed: false });
  });

  it('fills the box of a pack that fills, and scales a pack in its natural box', () => {
    const parts = {
      root: [{ type: 'rect', width: 'box.width', height: 'box.height / 2', fill: '#ffffff' }],
    };
    const natural = packWith({ box: { width: 300, height: 80, resize: 'scale' }, ...parts });
    expect(only(frameOf(natural), 'rect')).toMatchObject({ width: 300, height: 40 });
    const fill = packWith({
      box: { width: 300, height: 80, resize: 'fill', minWidth: 100 },
      ...parts,
    });
    expect(only(frameOf(fill, { box: { width: 640, height: 200 } }), 'rect')).toMatchObject({
      width: 640,
      height: 100,
    });
  });

  it('keeps the strokes inside the box and gives images their source', () => {
    const manifest = packWith({
      assets: { frame: { file: 'images/frame.png' } },
      root: [
        { type: 'rect', width: 10, height: 10, stroke: { width: 2, colour: '#ffffff' } },
        { type: 'image', src: 'frame', width: 10, height: 10, fit: 'cover' },
      ],
    });
    const nodes = frameOf(manifest);
    expect(nodes[0]).toMatchObject({ stroke: { width: 2 } });
    expect(nodes[1]).toMatchObject({ src: { source: 'pack', id: 'frame' }, fit: 'cover' });
  });

  it('reads fit, align, valign and blend from an enum parameter, and a picture from an asset one', () => {
    const choice = (key: string, values: string[]) => ({
      key,
      kind: 'enum',
      label: key,
      default: values[0],
      choices: values.map((value) => ({ value, label: value })),
    });
    const manifest = packWith({
      params: [
        choice('fit', ['fill', 'cover']),
        choice('side', ['left', 'right']),
        choice('level', ['top', 'bottom']),
        choice('mix', ['normal', 'add']),
        { key: 'file', kind: 'asset', label: 'File', default: '', types: ['png'] },
      ],
      root: [
        { type: 'image', src: 'var(--file)', width: 10, height: 10, fit: 'var(--fit)' },
        {
          type: 'text',
          text: 'a',
          align: 'var(--side)',
          valign: 'var(--level)',
          blend: 'var(--mix)',
        },
      ],
    });
    const picture = { kind: 'image', source: 'library', id: 'a'.repeat(64) } as const;
    const params = { fit: 'cover', side: 'right', level: 'bottom', mix: 'add', file: picture };
    const [image, text] = frameOf(manifest, { params });
    expect(image).toMatchObject({ src: picture, fit: 'cover' });
    expect(text).toMatchObject({ align: 'right', valign: 'bottom', blend: 'add' });
    // No file chosen: no picture, so no image; the keywords follow the parameters' defaults.
    const defaults = { fit: 'fill', side: 'left', level: 'top', mix: 'normal', file: null };
    const [none, first] = frameOf(manifest, { params: defaults });
    expect(none).toMatchObject({ type: 'text', align: 'left', valign: 'top', blend: 'normal' });
    expect(first).toBeUndefined();
  });
});
