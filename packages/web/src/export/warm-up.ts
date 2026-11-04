/**
 * What an export that starts in the middle of a video has to go through first. A frame depends
 * on the frames before it only through what goes on from one frame to the next (a play's
 * session, an element's animation state), so the first frame to go through is the earliest one
 * from which every such thing the first drawn frame has was in every frame up to it.
 */

import type { Layer } from '@ord/core/edit';

/**
 * The keys of what `layers` draws that goes on from one frame to the next: the playbacks (by
 * session) and every element (by element id), whatever it reads: the compositor goes on with an
 * element that was in the previous frame wherever its data comes from, so one that reads the play
 * in one frame and the result on a card in the next is the same run.
 */
export function continuingKeys(layers: readonly Layer[]): Set<string> {
  const keys = new Set<string>();
  for (const layer of layers) {
    if (layer.kind === 'play') keys.add(`session:${layer.session}`);
    else if (layer.kind === 'fail') keys.add(`session:fail:${layer.clipId}`);
    else if (layer.kind === 'element') keys.add(`element:${layer.elementId}`);
  }
  return keys;
}

/**
 * The first frame to go through (without drawing it) before drawing frame `index`: the earliest
 * frame from which every key of `index` is in every frame up to `index`. `keysAt` gives the keys
 * of a frame (see `continuingKeys`). `limit` stops the search that many frames before `index`: a
 * quicker start for a caller that can do with a frame that may differ a little from the exact one.
 */
export function warmUpStart(
  index: number,
  keysAt: (frame: number) => ReadonlySet<string>,
  limit: number = Number.POSITIVE_INFINITY,
): number {
  const remaining = new Set(keysAt(index));
  let start = index;
  const earliest = Math.max(0, index - limit);
  for (let at = index - 1; at >= earliest && remaining.size > 0; at--) {
    const present = keysAt(at);
    for (const key of [...remaining]) if (!present.has(key)) remaining.delete(key);
    start = remaining.size === 0 ? at + 1 : at;
  }
  return start;
}
