/**
 * Where the rows of a leaderboard are drawn: the node a style made for each row of
 * `leaderboard.rows`, as fractions of the pack's box. The monitor picks a row by a click on it.
 * A view of a style pack lists its rows under the key of its clip's look while it is alive, as
 * `framed-sites.ts` lists the framed pictures; a row the clip does not draw now is not listed.
 */

import type { FrameNode, RowId } from '@ord/core';
import { rowIdOfItem } from './leaderboard-items.ts';

/** One row, as fractions of the pack's box (0–1). */
export interface RowSite {
  readonly id: RowId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * The rows under `nodes`, in the order they are drawn: the outermost node made for a row (what a
 * style draws inside it belongs to the row), placed by the groups' offsets and scales.
 */
export function rowSitesOf(
  nodes: readonly FrameNode[],
  box: Readonly<{ width: number; height: number }>,
): RowSite[] {
  const found: RowSite[] = [];
  if (box.width > 0 && box.height > 0) collect(nodes, 0, 0, 1, 1, box, found);
  return found;
}

function collect(
  nodes: readonly FrameNode[],
  left: number,
  top: number,
  scaleX: number,
  scaleY: number,
  box: Readonly<{ width: number; height: number }>,
  into: RowSite[],
): void {
  for (const node of nodes) {
    // A node's scale keeps its origin fixed.
    const [moveX, moveY] = node.translate ?? [0, 0];
    const x = left + (node.x + moveX + node.originX * (1 - node.scaleX)) * scaleX;
    const y = top + (node.y + moveY + node.originY * (1 - node.scaleY)) * scaleY;
    const sx = scaleX * node.scaleX;
    const sy = scaleY * node.scaleY;
    const id = rowIdOfItem(node.item);
    if (id !== undefined) {
      into.push({
        id,
        x: x / box.width,
        y: y / box.height,
        w: (node.width * sx) / box.width,
        h: (node.height * sy) / box.height,
      });
    } else if (node.type === 'group') {
      collect(node.children, x, y, sx, sy, box, into);
    }
  }
}

const owners = new Map<string, Set<() => readonly RowSite[]>>();

/** Lists the rows `read` gives under `key` until the returned function is called. */
export function registerRowSites(key: string, read: () => readonly RowSite[]): () => void {
  const set = owners.get(key) ?? new Set<() => readonly RowSite[]>();
  owners.set(key, set);
  set.add(read);
  return () => {
    set.delete(read);
    if (set.size === 0) owners.delete(key);
  };
}

/** The rows drawn now for the clip look `key`. */
export function rowSites(key: string): readonly RowSite[] {
  const sets = owners.get(key);
  return sets === undefined ? [] : [...sets].flatMap((read) => read());
}
