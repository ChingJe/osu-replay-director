/**
 * The limits of one frame: a pack within every limit of its file may still ask a frame to draw
 * far too much. Such a frame is not drawn, with the reason, and the pack stays installed.
 */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { FrameLimitError } from '../src/style-packs/run/frame.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { frameOf } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A row of `texts` texts that each end before a mark of their own, then the next level inside. */
function level(at: number, levels: number, texts: number): Json {
  const row = Array.from({ length: texts }, (_, k) => ({
    type: 'text',
    id: `t${at}x${k}`,
    text: 'ABCDEFGHIJ',
    size: 10,
    shrink: 'both',
    minShrink: 0.1,
    endBefore: { node: `m${at}x${k}`, gap: 0 },
  }));
  const children: Json[] = [
    { type: 'group', layout: { direction: 'row', gap: 0 }, children: row },
    ...row.map((_, k) => ({
      type: 'rect',
      id: `m${at}x${k}`,
      x: 10 * k + 10,
      y: 0,
      width: 1,
      height: 1,
      fill: '#ffffff',
    })),
  ];
  if (at < levels) children.push(level(at + 1, levels, texts));
  return { type: 'group', children };
}

function sound(json: Json): StylePackManifest {
  const result = validateStylePack(
    { ...minimalPack(), formatVersion: 3, id: 'test:score.run', ...json },
    ['style.json'],
  );
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

describe('a frame that would draw too many nodes', () => {
  it('is not drawn, saying why, though the pack is sound', () => {
    const manifest = sound({ root: [level(1, 3, 40)] });
    expect(() => frameOf(manifest)).toThrow(FrameLimitError);
    expect(() => frameOf(manifest)).toThrow(
      `more than ${STYLE_PACK_LIMITS.frameNodes} nodes in one frame`,
    );
  });

  it('leaves a pack that nests a few texts that end before a node drawn as before', () => {
    expect(frameOf(sound({ root: [level(1, 3, 5)] })).length).toBe(1);
  });
});
