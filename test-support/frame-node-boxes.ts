/**
 * Where the nodes of a frame with given ids are drawn: each one's box in the frame's own pixels
 * (its place, turn and scale composed down the tree). For the checks of things that are not text,
 * such as the plates of a row, which the text box checker does not look at.
 */
import type { FrameNode } from '../packages/core/src/style-packs/run/frame-types.ts';
import { IDENTITY, compose, corners, own } from './frame-affine.ts';
import type { Map2 } from './frame-affine.ts';

/** A box, `[x0, y0, x1, y1]`, in the frame's pixels. */
export type NodeBox = readonly [number, number, number, number];

/** The box of every group and rectangle of `nodes` (and under them) whose id is in `ids`. */
export function boxesOfIds(
  nodes: readonly FrameNode[],
  ids: ReadonlySet<string>,
  map: Map2 = IDENTITY,
): NodeBox[] {
  return nodes.flatMap((node) => {
    const here = compose(map, own(node));
    const found: NodeBox[] =
      node.id !== null && ids.has(node.id) && (node.type === 'group' || node.type === 'rect')
        ? [
            corners(here, [
              [0, 0],
              [node.width, 0],
              [node.width, node.height],
              [0, node.height],
            ]),
          ]
        : [];
    return node.type === 'group' ? [...found, ...boxesOfIds(node.children, ids, here)] : found;
  });
}

/**
 * The plates of the mods row of a thumbnail, whole: a leaning plate (`-lean`) is its body between
 * two ends in a group of its own; the plain row's plates are `mod`, the others' `mod-badge`.
 */
export function modPlates(frame: readonly FrameNode[]): NodeBox[] {
  for (const id of ['mod-lean', 'mod', 'mod-badge-lean', 'mod-badge']) {
    const found = boxesOfIds(frame, new Set([id]));
    if (found.length > 0) return found;
  }
  return [];
}
