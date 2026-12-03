/**
 * Where the pictures a user framed (a player's avatar or cover chosen for a clip) are drawn: the
 * frame the style puts each in. The inspector draws its framing preview in the real proportions of
 * that frame, and the monitor lets the picture be dragged and zoomed inside it. A view of a style
 * pack lists its frames under the key of its clip's look while it is alive; a frame the clip does
 * not draw now (it is out of its time) is not listed.
 */

import type { FrameNode } from '@ord/core';

/** One frame, as fractions of the pack's box (0–1), and its size in the pack's own pixels. */
export interface FramedSite {
  /** The file the picture in the frame is. */
  readonly sha256: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** The frame's size in the pack's pixels: its proportions are the picture's frame. */
  readonly width: number;
  readonly height: number;
}

/** The frames of the pictures framed by the user under `nodes`, placed by the groups' offsets and scales. */
function collect(
  nodes: readonly FrameNode[],
  left: number,
  top: number,
  scaleX: number,
  scaleY: number,
  box: Readonly<{ width: number; height: number }>,
  into: FramedSite[],
): void {
  for (const node of nodes) {
    // A node's scale keeps its origin fixed.
    const [moveX, moveY] = node.translate ?? [0, 0];
    const x = left + (node.x + moveX + node.originX * (1 - node.scaleX)) * scaleX;
    const y = top + (node.y + moveY + node.originY * (1 - node.scaleY)) * scaleY;
    const sx = scaleX * node.scaleX;
    const sy = scaleY * node.scaleY;
    if (node.type === 'group') {
      collect(node.children, x, y, sx, sy, box, into);
    } else if (
      node.type === 'image' &&
      node.src.frame !== undefined &&
      node.src.source === 'library'
    ) {
      const width = node.width * sx;
      const height = node.height * sy;
      into.push({
        sha256: node.src.id,
        x: x / box.width,
        y: y / box.height,
        w: width / box.width,
        h: height / box.height,
        width,
        height,
      });
    }
  }
}

/** The frames of the user's framed pictures in a pack's drawn `nodes`, in a pack box of `box`. */
export function framedSitesOf(
  nodes: readonly FrameNode[],
  box: Readonly<{ width: number; height: number }>,
): FramedSite[] {
  const found: FramedSite[] = [];
  if (box.width > 0 && box.height > 0) collect(nodes, 0, 0, 1, 1, box, found);
  return found;
}

const owners = new Map<string, Set<() => readonly FramedSite[]>>();
let version = 0;
const watchers = new Set<() => void>();

function changed(): void {
  version++;
  for (const listener of watchers) listener();
}

/** Lists the frames `read` gives under `key` until the returned function is called. */
export function registerFramedSites(key: string, read: () => readonly FramedSite[]): () => void {
  const set = owners.get(key) ?? new Set<() => readonly FramedSite[]>();
  owners.set(key, set);
  set.add(read);
  changed();
  return () => {
    set.delete(read);
    if (set.size === 0) owners.delete(key);
    changed();
  };
}

/** The frames drawn now for the clip look `key`. */
export function framedSites(key: string): readonly FramedSite[] {
  const sets = owners.get(key);
  return sets === undefined ? [] : [...sets].flatMap((read) => read());
}

/** A number that changes whenever a view comes or goes (a panel that shows the frames draws again). */
export function framedSitesVersion(): number {
  return version;
}

/** Calls `listener` whenever a view comes or goes (the monitor draws its framing handles again). */
export function watchFramedSites(listener: () => void): () => void {
  watchers.add(listener);
  return () => watchers.delete(listener);
}
