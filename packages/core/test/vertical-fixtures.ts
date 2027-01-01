import { IDENTITY, compose, own } from '../src/style-folders/frame-affine.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { LookId } from '../src/theme/looks.ts';

export const VERTICAL_LOOKS = [
  'arc',
  'block',
  'hairline',
  'arcade',
  'riso',
  'visor',
  'facet',
] as const satisfies readonly LookId[];

interface Written {
  readonly text: string;
  /** px of the style, as drawn. */
  readonly size: number;
}

/** The texts of a frame by the id of the node. */
export function written(nodes: readonly FrameNode[], outer = IDENTITY): [string | null, Written][] {
  return nodes.flatMap((node) => {
    const map = compose(outer, own(node));
    if (node.type === 'group') return written(node.children, map);
    if (node.type !== 'text' || node.text === '') return [];
    const { size, shrink, text } = node satisfies TextFrame;
    const drawn = size * shrink * Math.sqrt(Math.abs(map.a * map.d - map.b * map.c));
    return [[node.id, { text, size: drawn }]];
  });
}

/** The looks with cards of two plays of their own, in the order of their styles. */
export const PAIR_CARD_LOOKS = [
  'arc',
  'block',
  'hairline',
  'arcade',
  'riso',
  'visor',
  'facet',
] as const;
