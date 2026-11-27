/**
 * `italic` is a text property that, like `colour` and `weight`, a group passes on to the texts
 * under it. A text that is upright has no `italic` in its frame (and in what the measurer is
 * asked), so the frames of packs that never write it are what they were.
 */
import { describe, expect, it } from 'vitest';
import type { TextMeasurer, TextRun } from '../src/style-packs/run/text-measure.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { MEASURER, frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';

const text = (properties: Record<string, unknown> = {}) => ({
  type: 'text',
  text: 'Ab',
  ...properties,
});

function textsOf(nodes: readonly FrameNode[]): TextFrame[] {
  return nodes.flatMap((node) =>
    node.type === 'text' ? [node] : node.type === 'group' ? textsOf(node.children) : [],
  );
}

describe('the text property italic', () => {
  it('is on the frame of an italic text, and absent from one that is upright', () => {
    const nodes = frameOf(
      packWith({ root: [text({ id: 'a', italic: true }), text({ id: 'b' })] }),
    ) as TextFrame[];
    expect(nodes[0]!.italic).toBe(true);
    expect(nodes[1]!.italic).toBeUndefined();
    expect(Object.hasOwn(nodes[1]!, 'italic')).toBe(false);
    const off = frameOf(packWith({ root: [text({ italic: false })] }));
    expect(Object.hasOwn(off[0]!, 'italic')).toBe(false);
  });

  it('is passed on by a group and can be taken back by a text under it', () => {
    const manifest = packWith({
      root: [
        {
          type: 'group',
          italic: true,
          children: [
            text({ id: 'inner' }),
            { type: 'group', children: [text({ id: 'deep' })] },
            text({ id: 'upright', italic: false }),
          ],
        },
        text({ id: 'outside' }),
      ],
    });
    const nodes = frameOf(manifest);
    const [group] = nodes as [GroupFrame];
    const byId = Object.fromEntries(textsOf(nodes).map((node) => [node.id, node.italic]));
    expect(byId).toEqual({ inner: true, deep: true, upright: undefined, outside: undefined });
    expect(group.children).toHaveLength(3);
  });

  it('can be an expression, such as a boolean parameter', () => {
    const manifest = packWith({
      params: [{ key: 'slant', kind: 'boolean', label: 'Slant', default: false }],
      root: [text({ italic: 'var(--slant)' })],
    });
    expect(only(frameOf(manifest, { params: { slant: true } }), 'text').italic).toBe(true);
    expect(only(frameOf(manifest, { params: { slant: false } }), 'text').italic).toBeUndefined();
  });

  it('leaves out a text whose italic has no value, like any property', () => {
    const manifest = packWith({
      root: [text({ italic: 'player.name == null ? null : true' })],
    });
    expect(frameOf(manifest, { values: { 'player.name': null } })).toEqual([]);
  });

  it('is what the measurer is asked for, so an italic text is measured in its face', () => {
    const runs: TextRun[] = [];
    const measurer: TextMeasurer = {
      measure: (run) => {
        runs.push(run);
        return MEASURER.measure(run);
      },
    };
    frameOf(packWith({ root: [text({ italic: true }), text()] }), { measurer });
    expect(runs.map((run) => run.italic)).toEqual([true, undefined]);
  });

  it('must be true, false or an expression of one', () => {
    const errors = (value: unknown): string[] => {
      const result = validateStylePack({ ...minimalPack(), root: [text({ italic: value })] }, [
        'style.json',
      ]);
      return result.ok ? [] : result.errors.map((error) => error.path);
    };
    expect(errors(true)).toEqual([]);
    expect(errors('var(--missing)')).not.toEqual([]);
    expect(errors(1)).toEqual(['root[0].italic']);
    expect(errors('1 + 1')).toEqual(['root[0].italic']);
  });
});
