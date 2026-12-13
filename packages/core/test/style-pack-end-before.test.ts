/**
 * `endBefore` of a text: the text has at most the room from its own left edge to the left edge of
 * another node as drawn, less a gap, and shrinks into it as it does for a `maxWidth`. Any pack of
 * format version 3 or later may use it.
 */
import { describe, expect, it } from 'vitest';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { frameOf } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** The nodes as the children of one group: texts end before their siblings in a group. */
const grouped = (nodes: unknown[]): unknown[] => [{ type: 'group', children: nodes }];

function packJson(root: unknown[], extra: Json = {}): Json {
  return { ...minimalPack(), formatVersion: 3, id: 'test:score.run', root, ...extra };
}

function problems(root: unknown[], extra: Json = {}): string[] {
  const result = validateStylePack(packJson(grouped(root), extra), ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

function soundPack(root: unknown[]): StylePackManifest {
  const result = validateStylePack(packJson(grouped(root)), ['style.json']);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

/** The text `id` of a frame, wherever it is. */
function textOf(nodes: readonly FrameNode[], id: string): TextFrame | undefined {
  for (const node of nodes) {
    if (node.type === 'text' && node.id === id) return node;
    if (node.type === 'group') {
      const inside = textOf(node.children, id);
      if (inside !== undefined) return inside;
    }
  }
  return undefined;
}

/** A text of 10 px: a character is 5 px wide with the fixed-width measurer. */
const text = (id: string, content: string, extra: Json = {}): Json => ({
  type: 'text',
  id,
  text: content,
  size: 10,
  ...extra,
});

const ENDS = { shrink: 'both', minShrink: 0.2 };

describe('a text that ends before another', () => {
  it('has the room up to the left edge of the node, less the gap', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value', gap: 4 } }),
        text('value', '1', { x: 30 }),
      ]),
    );
    const name = textOf(frame, 'name')!;
    expect(name.textWidth).toBeCloseTo(26, 6);
    expect(name.shrink).toBeCloseTo(0.52, 6);
  });

  it('is drawn as it is when it has the room', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDE', { ...ENDS, endBefore: { node: 'value', gap: 4 } }),
        text('value', '1', { x: 30 }),
      ]),
    );
    expect(textOf(frame, 'name')!.shrink).toBe(1);
    expect(textOf(frame, 'name')!.textWidth).toBe(25);
  });

  it('counts from the left edge of a right-aligned node as it is drawn', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value' } }),
        text('value', '123456', { x: 100, align: 'right' }),
      ]),
    );
    // The value is 30 px wide and ends at 100: it starts at 70.
    expect(textOf(frame, 'name')!.textWidth).toBe(50);
    const tight = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value' } }),
        text('value', '123456', { x: 60, align: 'right' }),
      ]),
    );
    expect(textOf(tight, 'name')!.textWidth).toBeCloseTo(30, 6);
  });

  it('counts from the node after its own fitting', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value' } }),
        text('value', '123456', { x: 100, align: 'right', maxWidth: 10, ...ENDS }),
      ]),
    );
    // The value shrinks to 10 px, so it starts at 90 and the name has all its 50 px.
    expect(textOf(frame, 'value')!.textWidth).toBeCloseTo(10, 6);
    expect(textOf(frame, 'name')!.textWidth).toBe(50);
  });

  it('keeps the smaller of its room and its own maxWidth', () => {
    const roomy = [
      text('name', 'ABCDEFGHIJ', { ...ENDS, maxWidth: 20, endBefore: { node: 'value' } }),
      text('value', '1', { x: 40 }),
    ];
    expect(textOf(frameOf(soundPack(roomy)), 'name')!.textWidth).toBeCloseTo(20, 6);
    const narrow = [
      text('name', 'ABCDEFGHIJ', { ...ENDS, maxWidth: 40, endBefore: { node: 'value' } }),
      text('value', '1', { x: 30 }),
    ];
    expect(textOf(frameOf(soundPack(narrow)), 'name')!.textWidth).toBeCloseTo(30, 6);
  });

  it('stops at the least size like a maxWidth does', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value', gap: 4 } }),
        text('value', '1', { x: 2 }),
      ]),
    );
    expect(textOf(frame, 'name')!.shrink).toBeCloseTo(0.2, 6);
  });

  it('finds a node in a group next to the text, and chains through the node a text ends before', () => {
    const frame = frameOf(
      soundPack([
        {
          type: 'group',
          layout: { direction: 'row', gap: 8 },
          children: [
            text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value', gap: 0 } }),
            text('grade', 'SS', { ...ENDS, endBefore: { node: 'value', gap: 0 } }),
          ],
        },
        {
          type: 'group',
          x: 60,
          children: [text('value', '1')],
        },
      ]),
    );
    // The grade (10 px) and the layout gap (8 px) stay after the name: 60 - 18 for the name.
    expect(textOf(frame, 'name')!.textWidth).toBeCloseTo(42, 6);
    const grade = textOf(frame, 'grade')!;
    expect(grade.x).toBeCloseTo(50, 6);
    expect(grade.x + grade.textWidth).toBeLessThanOrEqual(60 + 1e-6);
  });

  it('is left as it is when the node is not drawn', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value' } }),
        text('value', '1', { x: 10, visible: false }),
      ]),
    );
    expect(textOf(frame, 'name')!.shrink).toBe(1);
  });

  it('is left as it is when the node is a text with no characters', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value' } }),
        text('value', '', { x: 10 }),
      ]),
    );
    expect(textOf(frame, 'name')!.shrink).toBe(1);
  });

  it('is at its least size when the node stands left of the text', () => {
    const frame = frameOf(
      soundPack([
        text('name', 'ABCDEFGHIJ', { ...ENDS, x: 40, endBefore: { node: 'value' } }),
        text('value', '1', { x: 10 }),
      ]),
    );
    expect(textOf(frame, 'name')!.shrink).toBeCloseTo(0.2, 6);
  });

  it('does not count the node it ends before, or what follows it, in a row layout', () => {
    const row = (between: unknown[]) =>
      frameOf(
        soundPack([
          {
            type: 'group',
            layout: { direction: 'row', gap: 8 },
            children: [
              text('name', 'ABCDEFGHIJ', { ...ENDS, endBefore: { node: 'value', gap: 4 } }),
              ...between,
              text('value', '12345'),
              text('tail', 'XYZ'),
            ],
          },
        ]),
      );
    // The value comes after the name in the row, so the name is not made smaller to leave room
    // for it: the row lays the value out after the name, whatever the name's width.
    expect(textOf(row([]), 'name')!.shrink).toBe(1);
    // With a text between, that text is kept clear of; nothing is counted twice.
    const between = row([text('mid', 'XY')]);
    expect(textOf(between, 'name')!.shrink).toBe(1);
    expect(textOf(between, 'mid')!.textWidth).toBe(10);
  });

  it('draws nothing different for a pack that does not use it', () => {
    const plain = frameOf(
      soundPack([text('name', 'ABCDEFGHIJ', ENDS), text('value', '1', { x: 30 })]),
    );
    expect(textOf(plain, 'name')!.shrink).toBe(1);
  });
});

describe('endBefore in a pack', () => {
  const name = (extra: Json = {}) =>
    text('name', 'ABC', { endBefore: { node: 'value', gap: 4 }, ...extra });
  const value = text('value', '1', { x: 30 });

  it('is accepted on a left-aligned text of one line with an id', () => {
    expect(problems([name(), value])).toEqual([]);
    expect(problems([name({ align: 'left' }), value])).toEqual([]);
  });

  it('is refused in a pack of version 2', () => {
    expect(problems([name(), value], { formatVersion: 2 })).toEqual([
      'root[0].children[0].endBefore: needs formatVersion 3 or later (this pack says 2)',
    ]);
  });

  it('is refused a node that is not there, or that is the text itself', () => {
    expect(problems([name({ endBefore: { node: 'nothing' } }), value])).toEqual([
      expect.stringContaining(
        'root[0].children[0].endBefore.node: "nothing" is not under a group this text is in',
      ),
    ]);
    expect(problems([name({ endBefore: { node: 'name' } }), value])).toEqual([
      'root[0].children[0].endBefore.node: is the text itself',
    ]);
  });

  it('is refused a node that is not under a group around the text', () => {
    const inside = { type: 'group', children: [value] };
    expect(problems([{ type: 'group', children: [name(), inside] }])).toEqual([]);
    // The groups of the root are not one group: a text of one cannot end before a node of another.
    const apart = validateStylePack(
      packJson([
        { type: 'group', children: [name()] },
        { type: 'group', children: [value] },
      ]),
      ['style.json'],
    );
    expect(apart.ok).toBe(false);
    expect(apart.ok ? [] : apart.errors.map(formatStylePackError)).toEqual([
      expect.stringContaining('is not under a group this text is in'),
    ]);
  });

  it('is refused texts that end before each other in a circle', () => {
    const one = text('one', 'A', { endBefore: { node: 'two' } });
    const two = text('two', 'B', { endBefore: { node: 'one' } });
    expect(problems([one, two])).toEqual([
      expect.stringContaining('end before each other in a circle'),
    ]);
  });

  it('is refused on a text that wraps, is not left-aligned or has no id', () => {
    expect(problems([name({ wrap: true, width: 40 }), value])).toEqual([
      expect.stringContaining('cannot be used when the text wraps'),
    ]);
    for (const align of ['center', 'right']) {
      expect(problems([name({ align }), value])).toEqual([
        expect.stringContaining('cannot be used unless the text is aligned left'),
      ]);
    }
    const unnamed = { type: 'text', text: 'ABC', endBefore: { node: 'value' } };
    expect(problems([unnamed, value])).toEqual([
      expect.stringContaining('root[0].children[0].id: is required'),
    ]);
  });

  it('is refused on a node that is no text, and with keys it does not have', () => {
    expect(problems([{ type: 'rect', endBefore: { node: 'value' } }, value])).toEqual([
      'root[0].children[0].endBefore: is not a property of a rect node',
    ]);
    expect(problems([name({ endBefore: { node: 'value', side: 1 } }), value])).toEqual([
      'root[0].children[0].endBefore.side: is not a property of endBefore',
    ]);
  });

  it('is refused across the border of a repeat, and accepted inside one item', () => {
    const repeat = (item: unknown) => ({ type: 'repeat', count: 2, max: 2, item });
    const inside = repeat({ type: 'group', children: [name(), value] });
    expect(problems([inside])).toEqual([]);
    const outsideValue = repeat({ type: 'group', children: [name()] });
    expect(problems([outsideValue, value])).toEqual([
      expect.stringContaining('is outside the repeat this text is in'),
    ]);
    const outsideName = repeat({ type: 'group', children: [value] });
    expect(problems([name(), outsideName])).toEqual([
      expect.stringContaining('is not under a group this text is in'),
    ]);
  });

  it('is refused when more than three groups that hold such pairs stand in one another', () => {
    const level = (depth: number): unknown => {
      const pair = {
        type: 'group',
        children: [
          name({ id: `n${depth}`, endBefore: { node: `v${depth}` } }),
          text(`v${depth}`, '1'),
        ],
      };
      return depth === 0
        ? pair
        : { type: 'group', children: [...(pair.children as unknown[]), level(depth - 1)] };
    };
    expect(problems([level(2)])).toEqual([]);
    expect(problems([level(3)])).toEqual([
      expect.stringContaining('is the outermost of more than 3 groups inside one another'),
    ]);
  });

  it('lets overflow ellipsis stand on an endBefore alone, and still needs minShrink', () => {
    expect(problems([name({ overflow: 'ellipsis', minShrink: 0.5 }), value])).toEqual([]);
    expect(problems([name({ overflow: 'ellipsis' }), value])).toEqual([
      expect.stringContaining('root[0].children[0].overflow: needs minShrink:'),
    ]);
  });
});
