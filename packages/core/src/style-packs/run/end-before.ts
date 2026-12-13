/**
 * `endBefore` of a text: the room it has is counted from the frame as drawn. The node that holds
 * the text and the node it names is drawn once without the limit, which tells where the named
 * node stands (after its own fitting and its group's layout); the room is the distance from the
 * text's left edge to that node's left edge, less the gap and, for a text in a row layout, the
 * texts that follow it in the row. The group is then drawn again with the room as the text's
 * `maxWidth` (the smaller one holds). See `FrameBuilder.node`.
 */

import type { CompiledNode } from './program.ts';
import type { FrameNode, GroupFrame, TextFrame } from './frame-types.ts';
import { ALIGN_SHARE } from './text-lines.ts';

/** A node of a frame with where its box starts in the pixels of the node the search began in. */
interface Found {
  readonly node: FrameNode;
  readonly x: number;
  readonly parent: GroupFrame | null;
}

/** The first node `id` among `nodes` or under them, with its place. */
function find(
  nodes: readonly FrameNode[],
  id: string,
  x: number,
  parent: GroupFrame | null,
): Found | null {
  for (const node of nodes) {
    if (node.id === id) return { node, x: x + node.x, parent };
    if (node.type === 'group') {
      const inside = find(node.children, id, x + node.x, node);
      if (inside !== null) return inside;
    }
  }
  return null;
}

/** Whether the node `id` is under `node`. */
const holds = (node: FrameNode, id: string): boolean =>
  node.type === 'group' && find(node.children, id, 0, null) !== null;

/** How far a text of the frame is from its anchor to its left edge: none, half or all its width. */
const leftEdge = (found: Found): number =>
  found.node.type === 'text'
    ? found.x - found.node.textWidth * ALIGN_SHARE[found.node.align]
    : found.x;

/** The size a node takes along a row. */
const along = (node: FrameNode): number => (node.type === 'text' ? node.textWidth : node.width);

/**
 * The room of each text of `limits` in `frame` (the frame of the node that holds them); a text
 * whose node is not drawn, or draws nothing, has none.
 */
export function endRooms(
  frame: FrameNode,
  limits: readonly CompiledNode[],
  gapOf: (text: CompiledNode) => number,
): Map<CompiledNode, number> {
  const rooms = new Map<CompiledNode, number>();
  if (frame.type !== 'group') return rooms;
  for (const limited of limits) {
    const text = find(frame.children, limited.id!, 0, frame);
    const target = find(frame.children, limited.endBefore!.node, 0, frame);
    if (text === null || text.node.type !== 'text' || target === null) continue;
    if ((target.node as TextFrame).type === 'text' && (target.node as TextFrame).text === '')
      continue;
    let after = 0;
    if (limited.rowGap !== null && text.parent !== null) {
      const row = text.parent.children;
      // What stands after the node it ends before is no business of the text's (the node and what
      // follows it are not counted).
      for (const next of row.slice(row.indexOf(text.node) + 1)) {
        if (next.id === limited.endBefore!.node || holds(next, limited.endBefore!.node)) break;
        after += along(next) + limited.rowGap;
      }
    }
    rooms.set(limited, leftEdge(target) - gapOf(limited) - text.x - after);
  }
  return rooms;
}

/** Whether two sets of rooms are the same (to a thousandth of a pixel). */
export function sameRooms(
  a: ReadonlyMap<CompiledNode, number>,
  b: ReadonlyMap<CompiledNode, number>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [text, room] of a) {
    const other = b.get(text);
    if (other === undefined || Math.abs(other - room) > 1e-3) return false;
  }
  return true;
}
