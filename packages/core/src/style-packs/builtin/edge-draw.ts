import type { StyleNode } from '../types.ts';
import { brackets } from './bracket-draw.ts';
import type { BracketsSpec } from './bracket-draw.ts';

export const MARK_EDGE = 3;

/** The colour of an edge that `ink` is read against on any background: dark round a light ink, light round a dark one. */
export const edgeAgainst = (ink: string): string => `(luma(${ink}) > 0.18 ? #000000 : #ffffff)`;

/** How wide the edge round a text of `size` px is; a size that is an expression is of a large text. */
export function textEdge(size: unknown): number {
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
    return [{ ...edgeUnder(node, colour, MARK_EDGE), outlineEdge: { auto: true } }, node];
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

/** What is drawn under an ellipse or a polygon to give it an edge `by` px wide. */
export function edgeUnder(node: StyleNode, colour: string, by: number): StyleNode {
  const line = (node.stroke as { width: number } | undefined)?.width ?? 0;
  const open = node.close === 'none';
  const under = {
    width: line + 2 * by,
    colour,
    ...(open ? { cap: 'square', join: 'miter' } : {}),
  };
  const edge: StyleNode = { ...node, id: `${String(node.id)}-edge`, stroke: under };
  if (node.fill !== undefined) edge.fill = colour;
  return node.type === 'ellipse' ? grown(edge, by) : edge;
}

/** An ellipse as much larger as its line, drawn inside it, is wider. */
function grown(ellipse: StyleNode, by: number): StyleNode {
  const { x = 0, y = 0, width, height } = ellipse as Record<string, number>;
  return {
    ...ellipse,
    x: x - by,
    y: y - by,
    width: width! + 2 * by,
    height: height! + 2 * by,
  };
}

/** `spec` of brackets with `room` left inside their box for the edge round them. */
export function insetBy(spec: BracketsSpec, room: number | string): BracketsSpec {
  if (room === 0) return spec;
  const by = (value: number | string): string => `${value} - 2 * ${room}`;
  return { ...spec, x: room, y: room, width: by(spec.width), height: by(spec.height) };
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
