/**
 * The Rows list built last, with what it was built from. The inspector is drawn again for every
 * frame the playhead moves to, and a list of a hundred rows is not made again for that: while
 * everything the list shows is the same it is the same element (which also keeps its scroll
 * position). It belongs to one inspector.
 */

import { boardViewKey } from '@ord/core';
import type { BoardQuery, RowId } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import type { RowPictures } from './context.ts';

/** Whether the lists `a` and `b` hold the same things (compared with `===`). */
function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((dep, at) => dep === b[at]);
}

export class RowsListCache {
  /** The list built last for each kind of list (`slot`): the leaderboard's rows, a card's best scores. */
  readonly #last = new Map<
    string,
    { readonly deps: readonly unknown[]; readonly list: HTMLElement }
  >();

  /** The list made for `deps`: the one made last (for `slot`) when they are the same, else `make()`'s. */
  get(deps: readonly unknown[], make: () => HTMLElement, slot = 'rows'): HTMLElement {
    const last = this.#last.get(slot);
    if (last !== undefined && sameDeps(last.deps, deps)) return last.list;
    const list = make();
    this.#last.set(slot, { deps, list });
    return list;
  }
}

/**
 * Where a list is scrolled to once the panel is drawn again: where it was while it is the list
 * of the same clips (`before` and `now` name what the panel was drawn for), the top otherwise.
 */
export function keptScroll(before: string | undefined, now: string, scrolled: number): number {
  return before === now ? scrolled : 0;
}

/**
 * What the list is made from: the list is made again when any of these is another. Everything the
 * list shows is here (the clips with the values of theirs that name the board, the board's data,
 * the pictures known, the rows selected, and the place of the replay's own row); its value, which
 * moves with the play, is written into the same list.
 */
export function listDeps(
  views: readonly { readonly clip: ElementClip; readonly query: BoardQuery }[],
  ctx: { readonly boardsVersion: number; readonly rowPictures: RowPictures },
  selected: readonly RowId[],
  liveRank: number | null,
): unknown[] {
  return [
    ...views.flatMap(({ clip, query }) => [
      clip,
      clip.styleId,
      clip.options,
      clip.player,
      clip.rows,
      boardViewKey(query),
    ]),
    ctx.boardsVersion,
    ctx.rowPictures.key,
    ctx.rowPictures.play.userId,
    ctx.rowPictures.play.name,
    selected.join(','),
    liveRank,
  ];
}

/** The list's lines with the replay's own row among them where its place puts it (the end without one). */
export function withLive<T>(
  rows: readonly { readonly shown: boolean }[],
  lines: readonly T[],
  live: T,
  place: number | null,
): T[] {
  if (place === null) return [...lines, live];
  const out: T[] = [];
  let listed = 0;
  let put = place <= 1;
  if (put) out.push(live);
  rows.forEach((row, at) => {
    out.push(lines[at]!);
    if (row.shown) listed++;
    if (!put && listed >= place - 1) {
      out.push(live);
      put = true;
    }
  });
  if (!put) out.push(live);
  return out;
}
