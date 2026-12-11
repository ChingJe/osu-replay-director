/** Where the plates of a thumbnail's mods row are drawn (see `frame-node-boxes.ts`). */
import type { FrameNode } from '../packages/core/src/style-packs/run/frame-types.ts';
import { boxesOfIds } from './frame-node-boxes.ts';
import type { NodeBox } from './frame-node-boxes.ts';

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
