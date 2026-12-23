/** The dark edge of the looks without plates: round texts, marks and brackets that stand on the picture. */

import type { StyleNode } from '../types.ts';
import { brackets } from './bracket-draw.ts';
import type { BracketsSpec } from './bracket-draw.ts';

const MARK_EDGE = 3;

/** How wide the edge round a text of `size` px is; a size that is an expression is of a large text. */
function textEdge(size: unknown): number {
  return typeof size === 'number' ? Math.min(7, Math.max(3, Math.round(size * 0.08))) : 6;
}

/**
 * `node` with an edge of `colour` round every text, ellipse and polygon in it. The edge of a shape
 * is a node before it, so a shape must not be a child of a row.
 */
export function edged(node: StyleNode, colour: string): StyleNode[] {
  if (node.type === 'text') {
    return [{ ...node, outline: { width: textEdge(node.size), colour } }];
  }
  if (node.type === 'ellipse' || node.type === 'polygon') {
    const line = (node.stroke as { width: number } | undefined)?.width ?? 0;
    const open = node.close === 'none';
    const under = {
      width: line + 2 * MARK_EDGE,
      colour,
      ...(open ? { cap: 'square', join: 'miter' } : {}),
    };
    const edge: StyleNode = { ...node, id: `${String(node.id)}-edge`, stroke: under };
    if (node.fill !== undefined) edge.fill = colour;
    return [node.type === 'ellipse' ? grown(edge) : edge, node];
  }
  const children = node.children as StyleNode[] | undefined;
  const item = node.item as StyleNode | undefined;
  return [
    {
      ...node,
      ...(children === undefined
        ? {}
        : { children: children.flatMap((child) => edged(child, colour)) }),
      ...(item === undefined ? {} : { item: edged(item, colour).at(-1)! }),
    },
  ];
}

/** An ellipse as much larger as its line, drawn inside it, is wider. */
function grown(ellipse: StyleNode): StyleNode {
  const { x = 0, y = 0, width, height } = ellipse as Record<string, number>;
  return {
    ...ellipse,
    x: x - MARK_EDGE,
    y: y - MARK_EDGE,
    width: width! + 2 * MARK_EDGE,
    height: height! + 2 * MARK_EDGE,
  };
}

/** Brackets that leave the room for their edge inside the box, for `edged` to draw it. */
export function insetBrackets(
  id: string,
  spec: Pick<BracketsSpec, 'arm' | 'stroke' | 'colour'> & {
    readonly x?: number;
    readonly y?: number;
    readonly width: number;
    readonly height: number;
  },
): StyleNode {
  const { x = 0, y = 0, width, height } = spec;
  return brackets(id, {
    ...spec,
    x: x + MARK_EDGE,
    y: y + MARK_EDGE,
    width: width - 2 * MARK_EDGE,
    height: height - 2 * MARK_EDGE,
  });
}
