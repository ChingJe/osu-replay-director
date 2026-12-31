/**
 * The width a group that hugs its children is held to (`minWidth`, `maxWidth`), and a repeat
 * whose items follow each other in a row (`layout`): what a badge that is at least so wide and
 * a row of badges of different widths need.
 */
import { describe, expect, it } from 'vitest';
import { huggedBox } from '../src/style-packs/run/frame-fit.ts';
import type { GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

const rect = (width: number, height: number, more: Json = {}): Json => ({
  type: 'rect',
  x: 0,
  y: 0,
  width,
  height,
  fill: '#ffffff',
  ...more,
});

function hugging(group: Json, input = {}): GroupFrame {
  return only(
    frameOf(packWith({ root: [{ type: 'group', hug: true, ...group }] }), input),
    'group',
  );
}

function problems(root: unknown[]): string[] {
  const result = validateStylePack({ ...minimalPack(), root }, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the width limits of a group that hugs', () => {
  const padding = [0, 5, 0, 5];

  it('widen a hugged box that is narrower than minWidth, from where it starts', () => {
    const group = hugging({ padding, minWidth: 80, children: [rect(20, 10, { x: 5 })] });
    // The content is 20 wide, 30 with the padding: 80 is wider, the left edge stays.
    expect(group).toMatchObject({ x: 0, width: 80, height: 10 });
    expect(group.children[0]).toMatchObject({ x: 5 });
  });

  it('cut a hugged box that is wider than maxWidth, leaving the children where they are', () => {
    const group = hugging({ padding, maxWidth: 40, children: [rect(100, 10)] });
    expect(group).toMatchObject({ x: -5, width: 40 });
    expect(group.children[0]).toMatchObject({ x: 5, width: 100 });
  });

  it('leave a box between them alone, and let the narrowest win where they cross', () => {
    expect(
      hugging({ padding, minWidth: 10, maxWidth: 200, children: [rect(20, 10)] }),
    ).toMatchObject({
      width: 30,
    });
    expect(hugging({ minWidth: 60, maxWidth: 40, children: [rect(20, 10)] })).toMatchObject({
      width: 60,
    });
  });

  it('take expressions, and treat one that is below 0 as 0', () => {
    const group = hugging(
      { minWidth: 'combo * 2', children: [rect(20, 10)] },
      { values: { combo: 50 } },
    );
    expect(group.width).toBe(100);
    expect(hugging({ maxWidth: '0 - 5', children: [rect(20, 10)] }).width).toBe(0);
  });

  it('keep the written box of a group with nothing to measure', () => {
    const group = hugging({ width: 90, height: 12, minWidth: 200, children: [] });
    expect(group).toMatchObject({ width: 90, height: 12 });
  });

  it('keep what centerX centres in the middle of the held box', () => {
    const wide = hugging({
      padding,
      minWidth: 100,
      centerX: true,
      children: [rect(20, 10, { x: 5 })],
    });
    expect(wide.width).toBe(100);
    expect(wide.children[0]).toMatchObject({ x: 40 });
    // Cut narrower than its content, the content still sits in the middle.
    const cut = hugging({
      padding,
      maxWidth: 20,
      centerX: true,
      children: [rect(60, 10, { x: 5 })],
    });
    expect(cut.children[0]).toMatchObject({ x: -20 });
  });

  it('count in a layout with the width they are held to', () => {
    const row = only(
      frameOf(
        packWith({
          root: [
            {
              type: 'group',
              width: 200,
              layout: { direction: 'row', gap: 10 },
              children: [
                { type: 'group', hug: true, minWidth: 50, children: [rect(20, 10)] },
                rect(20, 10),
              ],
            },
          ],
        }),
      ),
      'group',
    );
    expect(row.children[1]).toMatchObject({ x: 60 });
  });

  it('are in the pure fitting too', () => {
    const content = { x: 20, y: 30, width: 60, height: 30 };
    const written = { width: 1, height: 1 };
    expect(huggedBox(content, [0, 0, 0, 0], written, { min: 100, max: 400 }).width).toBe(100);
    expect(huggedBox(content, [0, 0, 0, 0], written, { min: 0, max: 40 }).width).toBe(40);
    expect(huggedBox(content, [0, 0, 0, 0], written).width).toBe(60);
  });
});

describe('the checks of the width limits', () => {
  it('want numbers or expressions, none below 0, and only with hug', () => {
    expect(
      problems([{ type: 'group', children: [], hug: true, minWidth: 10, maxWidth: 20 }]),
    ).toEqual([]);
    expect(problems([{ type: 'group', children: [], hug: true, minWidth: 'combo + 1' }])).toEqual(
      [],
    );
    expect(problems([{ type: 'group', children: [], hug: true, maxWidth: -3 }])).toEqual([
      'root[0].maxWidth: -3 is below 0',
    ]);
    expect(problems([{ type: 'group', children: [], hug: true, minWidth: '#fff' }])).toEqual([
      'root[0].minWidth: is colour, where number is wanted',
    ]);
    expect(problems([{ type: 'group', children: [], minWidth: 10 }])).toEqual([
      'root[0].minWidth: is only used with hug',
    ]);
  });

  it('keep minWidth to groups', () => {
    expect(problems([{ type: 'rect', minWidth: 10 }])).toEqual([
      'root[0].minWidth: is not a property of a rect node',
    ]);
  });
});

describe('a repeat with a layout', () => {
  const badge = (text: string): Json => ({
    type: 'group',
    hug: true,
    padding: [0, 4, 0, 4],
    children: [{ type: 'text', text, size: 10, x: 0, y: 0 }],
  });

  it('puts its items one after another, as a group does its children', () => {
    const manifest = packWith({
      root: [
        {
          type: 'repeat',
          id: 'row',
          count: 3,
          max: 3,
          width: 200,
          layout: { direction: 'row', gap: 6, align: 'end' },
          item: badge('abcd'),
        },
      ],
    });
    const row = only(frameOf(manifest), 'group');
    // Each badge: four characters of 5 px and 8 of padding, 28 wide; three and the gaps, 96.
    expect(row.children.map((child) => child.x)).toEqual([104, 138, 172]);
    expect(row.children.every((child) => child.width === 28)).toBe(true);
  });

  it('lays out items of different widths by what each hugs', () => {
    const manifest = packWith({
      root: [
        {
          type: 'repeat',
          id: 'row',
          count: 3,
          max: 3,
          layout: { direction: 'row', gap: 2 },
          item: {
            type: 'group',
            hug: true,
            minWidth: 30,
            children: [
              { type: 'text', text: "{index == 1 ? 'a long text' : 'a'}", size: 10, x: 0, y: 0 },
            ],
          },
        },
      ],
    });
    const row = only(frameOf(manifest), 'group');
    const widths = row.children.map((child) => (child as GroupFrame).width);
    expect(widths).toEqual([30, 55, 30]);
    expect(row.children.map((child) => child.x)).toEqual([0, 32, 89]);
    expect((row.children[1] as GroupFrame).children[0]).toMatchObject({
      type: 'text',
    } as Partial<TextFrame>);
  });

  it('checks the layout like a group, and wants a width for align', () => {
    const repeat = { type: 'repeat', count: 1, max: 1, item: { type: 'rect' } };
    expect(problems([{ ...repeat, layout: { direction: 'row', gap: 4 } }])).toEqual([]);
    expect(problems([{ ...repeat, layout: { direction: 'diagonal' } }])).toEqual([
      'root[0].layout.direction: must be row or column',
    ]);
    expect(problems([{ ...repeat, layout: { direction: 'row', align: 'end' } }])).toEqual([
      "root[0].layout: align end needs the repeat's width",
    ]);
    expect(
      problems([{ ...repeat, width: 100, layout: { direction: 'row', align: 'end' } }]),
    ).toEqual([]);
  });
});

describe('fitWidth of a group that hugs', () => {
  const padding = [0, 5, 0, 5];

  it('draws a box wider than it smaller, about its middle, and keeps the box as it is', () => {
    const group = hugging({ padding, fitWidth: 55, children: [rect(100, 10)] });
    // 110 wide with the padding: scaled by a half, nothing cut and nothing moved.
    expect(group).toMatchObject({ x: -5, width: 110, scaleX: 0.5, scaleY: 0.5 });
    expect(group.children[0]).toMatchObject({ x: 5, width: 100 });
    expect(group.originX).toBe(55);
  });

  it('leaves a box that fits alone, and takes the scale the group has on top', () => {
    expect(hugging({ fitWidth: 200, children: [rect(100, 10)] })).toMatchObject({ scaleX: 1 });
    // The scale counts: 100 wide at twice the size is drawn 200 wide, so it shrinks to 50.
    expect(hugging({ fitWidth: 50, scale: 2, children: [rect(100, 10)] })).toMatchObject({
      scaleX: 0.5,
      scaleY: 0.5,
    });
    // Drawn exactly as wide as allowed: left as it is, at its own scale.
    expect(hugging({ fitWidth: 200, scale: 2, children: [rect(100, 10)] })).toMatchObject({
      scaleX: 2,
    });
  });

  it('takes an expression, and is only for a group that hugs', () => {
    expect(
      hugging({ fitWidth: 'combo', children: [rect(100, 10)] }, { values: { combo: 25 } }),
    ).toMatchObject({ scaleX: 0.25 });
    expect(problems([{ type: 'group', hug: true, fitWidth: -1, children: [] }])).toEqual([
      'root[0].fitWidth: -1 is below 0',
    ]);
    expect(problems([{ type: 'group', hug: true, fitWidth: 0, children: [] }])).toEqual([
      'root[0].fitWidth: must be above 0',
    ]);
    expect(problems([{ type: 'group', fitWidth: 10, children: [] }])).toEqual([
      'root[0].fitWidth: is only used with hug',
    ]);
  });
});

describe('an optional child of a row that is fitted to a width', () => {
  const drawn = (group: Json, input = {}): GroupFrame =>
    only(
      frameOf(
        packWith({ formatVersion: 6, root: [{ type: 'group', hug: true, ...group }] }),
        input,
      ),
      'group',
    );
  const row = (fitWidth: number, more: Json = {}) =>
    drawn({
      layout: { direction: 'row', gap: 10 },
      fitWidth,
      children: [rect(40, 10), rect(30, 10, { optional: true }), rect(20, 10)],
      ...more,
    });
  const widths = (group: GroupFrame) => group.children.map((child) => child.width);

  it('stays while the row is no wider, and goes before anything is drawn smaller', () => {
    // 110 with all three, 70 without the one that may go.
    expect(widths(row(110))).toEqual([40, 30, 20]);
    const narrow = row(109);
    expect(widths(narrow)).toEqual([40, 20]);
    expect(narrow).toMatchObject({ width: 70, scaleX: 1 });
    expect(narrow.children[1]).toMatchObject({ x: 50 });
    // Still too wide without it: what is left is drawn smaller.
    expect(row(35)).toMatchObject({ width: 70, scaleX: 0.5 });
    // The scale of the group counts, as it does for the width it is fitted to.
    expect(widths(row(150, { scale: 2 }))).toEqual([40, 20]);
  });

  it('goes as the expression says', () => {
    const chosen = (failed: boolean) =>
      drawn(
        {
          fitWidth: 50,
          layout: { direction: 'row', gap: 0 },
          children: [rect(40, 10), rect(30, 10, { optional: 'combo > 0' })],
        },
        { values: { combo: failed ? 1 : 0 } },
      );
    expect(widths(chosen(true))).toEqual([40]);
    expect(widths(chosen(false))).toEqual([40, 30]);
  });

  it('is written nowhere else, nor in a pack of an earlier version', () => {
    const fitting = {
      type: 'group',
      hug: true,
      fitWidth: 50,
      layout: { direction: 'row' },
      children: [rect(10, 10, { optional: true })],
    };
    const found = (root: unknown[], formatVersion = 6) => {
      const result = validateStylePack({ ...minimalPack(), formatVersion, root }, ['style.json']);
      return result.ok ? [] : result.errors.map(formatStylePackError);
    };
    expect(found([fitting])).toEqual([]);
    expect(found([fitting], 5)).toEqual([expect.stringContaining('formatVersion')]);
    const elsewhere = 'is only used on a child of a row of a group with hug and fitWidth';
    for (const without of ['hug', 'fitWidth', 'layout']) {
      const group: Json = { ...fitting };
      delete group[without];
      expect(found([group]), without).toContain(`root[0].children[0].optional: ${elsewhere}`);
    }
    expect(found([{ ...fitting, layout: { direction: 'column' } }])).toEqual([
      `root[0].children[0].optional: ${elsewhere}`,
    ]);
    expect(found([rect(10, 10, { optional: true })])).toEqual([`root[0].optional: ${elsewhere}`]);
    // Such a child is made once the row has its box, so nothing could leave it out to fit.
    for (const name of ['x', 'y', 'width', 'height']) {
      const shared = {
        ...fitting,
        children: [{ ...rect(10, 10, { optional: true }), [name]: '50%' }],
      };
      expect(found([shared]), name).toEqual([
        'root[0].children[0].optional: is not used on a child with a share of the group’s box in its place or size',
      ]);
    }
  });
});
