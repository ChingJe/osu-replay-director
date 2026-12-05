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

/** One row of the board a style drew from, as its list `leaderboard.rows` has it now. */
export interface DrawnRow {
  /** The row's id; undefined for the play's own row. */
  readonly id: RowId | undefined;
  readonly live: boolean;
  /** The place the row has (what the style draws as its rank); null for none. */
  readonly rank: number | null;
  readonly name: string;
  /** The row's value in the board's order (pp or total score); null for none. */
  readonly value: number | null;
}

const boards = new Map<string, Set<() => readonly DrawnRow[] | null>>();

/** Lists the board `read` gives under `key` until the returned function is called. */
export function registerDrawnRows(key: string, read: () => readonly DrawnRow[] | null): () => void {
  const set = boards.get(key) ?? new Set<() => readonly DrawnRow[] | null>();
  boards.set(key, set);
  set.add(read);
  return () => {
    set.delete(read);
    if (set.size === 0) boards.delete(key);
  };
}

/**
 * The rows the clip look `key` draws now, with the places it draws them in: the places of the
 * inspector's list are these. Null when no view of it draws a board (the clip is out of its time,
 * or its style does not read the rows).
 */
export function drawnRows(key: string): readonly DrawnRow[] | null {
  for (const read of boards.get(key) ?? []) {
    const rows = read();
    if (rows !== null) return rows;
  }
  return null;
}

/**
 * What a list of the rows `rows` shows of them, as one text: the place of each and the value of
 * the play's own row. It is another text when the list would read another place or value, so a
 * list drawn before the board was (a board is made again after a change of its rows) can tell
 * that it is to be drawn again. Null for no board.
 */
export function drawnRowsKey(rows: readonly DrawnRow[] | null): string | null {
  if (rows === null) return null;
  return rows
    .map((row) => `${row.id ?? ''}:${row.rank ?? ''}:${row.live ? (row.value ?? '') : ''}`)
    .join(',');
}

/** The rows of the items of a style's `leaderboard.rows` list, in `order`'s value. */
export function drawnRowsOf(items: unknown, order: 'pp' | 'score'): DrawnRow[] | null {
  if (!Array.isArray(items)) return null;
  return items.map((item: Record<string, unknown>) => {
    const value = order === 'pp' ? item.pp : item['score.total'];
    const rank = item.rank;
    return {
      id: rowIdOfItem(item),
      live: item.live === true,
      rank: typeof rank === 'number' ? rank : null,
      name: typeof item.name === 'string' ? item.name : '',
      value: typeof value === 'number' ? value : null,
    };
  });
}
