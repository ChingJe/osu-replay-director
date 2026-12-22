/**
 * Which rows of the selected leaderboards are selected in the inspector's Rows list (and on the
 * monitor): what the fields under the list change. It belongs to the clips selected: another
 * selection of clips starts with no row selected.
 */

import type { RowId } from '@ord/core';

/** What no row selected is, always the same list (a panel compares what it was drawn for with `===`). */
const NONE: readonly RowId[] = Object.freeze([]);

export class RowSelection {
  private selected: readonly RowId[] = [];
  private pressed: RowId | null = null;
  /** The clips the rows were selected for, as one text. */
  private owner = '';
  private readonly listeners = new Set<() => void>();

  /** The rows selected for the clips `clips`; none when they are not the clips the selection was made for. */
  rowsFor(clips: readonly string[]): readonly RowId[] {
    return this.owner === clips.join(',') ? this.selected : NONE;
  }

  /** The row the list of the clips `clips` goes to; null for none (the press took the row off the selection). */
  goesTo(clips: readonly string[]): RowId | null {
    return this.rowsFor(clips).find((row) => row === this.pressed) ?? null;
  }

  /** Selects `rows` (in the list of the clips `clips`), by a press on `pressed`. */
  set(clips: readonly string[], rows: readonly RowId[], pressed = rows.at(-1) ?? null): void {
    this.owner = clips.join(',');
    this.selected = rows;
    this.pressed = pressed;
    for (const listener of [...this.listeners]) listener();
  }

  /** The selection as it is, to be put back by {@link restore} (after the panel was made again). */
  snapshot(): { readonly clips: readonly string[]; readonly rows: readonly RowId[] } {
    return { clips: this.owner === '' ? [] : this.owner.split(','), rows: this.selected };
  }

  /** Puts back what {@link snapshot} gave. */
  restore(view: { readonly clips: readonly string[]; readonly rows: readonly RowId[] }): void {
    this.set(view.clips, view.rows);
  }

  /** Calls `listener` whenever the selection changes; returns the function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** The next selection after a press on row `id`: Ctrl toggles it, Shift extends from the last one, else it is the only one. */
export function nextSelection(
  order: readonly RowId[],
  selected: readonly RowId[],
  id: RowId,
  event: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): RowId[] {
  if (event.ctrlKey || event.metaKey) {
    return selected.includes(id) ? selected.filter((one) => one !== id) : [...selected, id];
  }
  if (event.shiftKey && selected.length > 0) {
    const from = order.indexOf(selected[selected.length - 1]!);
    const to = order.indexOf(id);
    if (from >= 0 && to >= 0) {
      const [low, high] = from < to ? [from, to] : [to, from];
      const others = [...selected, ...order.slice(low, high + 1)].filter((one) => one !== id);
      return [...new Set(others), id];
    }
  }
  return [id];
}
