/**
 * Where the nodes of a frame are as boxes, and what fitting a group to them takes: the content
 * box of a list of nodes (`contentBox`), the box a group that hugs its children gets
 * (`huggedBox`) and how far the children of a group that centres them move (`centreShift`).
 * Boxes are in the coordinates of the nodes' parent; none of them counts a node's `translate`,
 * `scale` or `rotate`, which only change how a node is drawn, never what it takes up. An edge
 * (`outlineEdge`) takes up nothing either.
 */

import type { FrameNode, TextFrame } from './frame-types.ts';
import type { CompiledNode } from './program.ts';
import { ALIGN_SHARE, textHeight } from './text-lines.ts';
import { isEdge } from './theme-outline.ts';

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The box of a text: the node's own where it has a width (or a height), else the size of the
 * text as drawn, put where its alignment holds it. A text that wraps is as high as its lines.
 */
function textBox(node: TextFrame): Box {
  const anchor = ALIGN_SHARE[node.align];
  const width = node.width > 0 ? node.width : node.textWidth;
  const x = node.width > 0 ? node.x : node.x - node.textWidth * anchor;
  if (node.height > 0) return { x, y: node.y, width, height: node.height };
  if (node.lines.length > 0) {
    const top = Math.min(...node.lines.map((line) => line.y));
    const bottom = Math.max(...node.lines.map((line) => line.y + line.height));
    return { x, y: node.y + top, width, height: bottom - top };
  }
  // A line of text has no box height of its own: it hangs from the node's y by its valign. The
  // box of a text with a cap edge is as high as a capital letter, and its baseline is at the
  // bottom of the box.
  const height = textHeight(node);
  const above =
    node.valign === 'top'
      ? 0
      : node.valign === 'middle'
        ? height / 2
        : node.valign === 'bottom'
          ? height
          : node.capEdge === undefined
            ? node.ascent
            : height;
  return { x, y: node.y - above, width, height };
}

/** The box of a polygon: its own when it has a size, else what its points cover. */
function polygonBox(node: Extract<FrameNode, { type: 'polygon' }>): Box | null {
  if (node.width > 0 && node.height > 0) return ownBox(node);
  if (node.points.length < 2) return null;
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (let at = 0; at + 1 < node.points.length; at += 2) {
    left = Math.min(left, node.points[at]!);
    right = Math.max(right, node.points[at]!);
    top = Math.min(top, node.points[at + 1]!);
    bottom = Math.max(bottom, node.points[at + 1]!);
  }
  return { x: node.x + left, y: node.y + top, width: right - left, height: bottom - top };
}

function ownBox(node: FrameNode): Box {
  return { x: node.x, y: node.y, width: node.width, height: node.height };
}

/**
 * The box a node takes up in its parent: a group that hugs its children is its own box, any
 * other group is what its children cover, and a node with nothing in it (a group without
 * children, a text with no characters) takes up nothing.
 */
export function nodeBox(node: FrameNode): Box | null {
  switch (node.type) {
    case 'text':
      return node.text === '' ? null : textBox(node);
    case 'polygon':
      return polygonBox(node);
    case 'group': {
      if (node.hugged === true) return ownBox(node);
      const inside = contentBox(node.children);
      return inside === null ? null : { ...inside, x: node.x + inside.x, y: node.y + inside.y };
    }
    default:
      return ownBox(node);
  }
}

/** The edges of the box that holds every node of `nodes`; null when none takes up anything. */
export function contentEdges(
  nodes: readonly FrameNode[],
): { left: number; top: number; right: number; bottom: number } | null {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  let found = false;
  for (const node of nodes) {
    const box = isEdge(node) ? null : nodeBox(node);
    if (box === null) continue;
    found = true;
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  return found ? { left, top, right, bottom } : null;
}

/** The box that holds every node of `nodes`; null when none takes up anything. */
export function contentBox(nodes: readonly FrameNode[]): Box | null {
  const edges = contentEdges(nodes);
  return edges === null
    ? null
    : {
        x: edges.left,
        y: edges.top,
        width: edges.right - edges.left,
        height: edges.bottom - edges.top,
      };
}

/** The padding of a group that hugs: top, right, bottom, left. */
export type Padding = readonly [number, number, number, number];

/** The narrowest and the widest a group that hugs gets (CSS `min-width` and `max-width`). */
export interface WidthLimits {
  readonly min: number;
  readonly max: number;
}

/**
 * The box of a group that hugs its children, in the group's own coordinates: the content box
 * grown by the padding, its width held between `limits` (the narrowest wins where they cross).
 * The children stay where they are, so the box is not at the group's origin unless the content
 * is. With no content the group keeps the box it was written with.
 */
export function huggedBox(
  content: Box | null,
  padding: Padding,
  written: { readonly width: number; readonly height: number },
  limits: WidthLimits = { min: 0, max: Number.POSITIVE_INFINITY },
): Box {
  if (content === null) return { x: 0, y: 0, width: written.width, height: written.height };
  const [top, right, bottom, left] = padding;
  return {
    x: content.x - left,
    y: content.y - top,
    width: Math.max(limits.min, Math.min(limits.max, content.width + left + right)),
    height: content.height + top + bottom,
  };
}

/**
 * How far content between the edges `start` and `end` moves to be in the middle of `length`. The
 * middle is taken from the two edges, as the sum of them halved, so that the result is the same
 * float as a drawing that centres by its edges.
 */
export function centreShift(start: number, end: number, length: number): number {
  return length / 2 - (start + end) / 2;
}

/** `node` moved by (`dx`, `dy`); the node itself when it does not move. */
export function moved(node: FrameNode, dx: number, dy: number): FrameNode {
  return dx === 0 && dy === 0 ? node : ({ ...node, x: node.x + dx, y: node.y + dy } as FrameNode);
}

/**
 * Puts the children one after another along the layout's axis, `gap` apart, and starts the row
 * at the start, middle or end of the group's own length on that axis.
 */
export function laidOut(
  layout: NonNullable<CompiledNode['layout']>,
  children: readonly FrameNode[],
  length: number,
): FrameNode[] {
  const row = layout.direction === 'row';
  const sizes = children.map((child) => {
    const text = child.type === 'text';
    return row ? (text ? child.textWidth : child.width) : text ? textHeight(child) : child.height;
  });
  const total = sizes.reduce((sum, size) => sum + size, 0) + layout.gap * (sizes.length - 1);
  const slack = length - total;
  let cursor = layout.align === 'center' ? slack / 2 : layout.align === 'end' ? slack : 0;
  return children.map((child, index) => {
    const size = sizes[index]!;
    // A text's `x` (or `y`) is the point its alignment holds it by, so in the slot the row
    // gives it, that is the slot's start, middle or end.
    const held = row && child.type === 'text' ? ALIGN_SHARE[child.align] : 0;
    const placed = row ? { ...child, x: cursor + size * held } : { ...child, y: cursor };
    cursor += size + layout.gap;
    return placed;
  });
}
