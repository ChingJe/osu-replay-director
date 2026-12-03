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
  /** The clips the rows were selected for, as one text. */
  private owner = '';
  private readonly listeners = new Set<() => void>();

  /** The rows selected for the clips `clips`; none when they are not the clips the selection was made for. */
  rowsFor(clips: readonly string[]): readonly RowId[] {
    return this.owner === clips.join(',') ? this.selected : NONE;
  }

  /** Selects `rows` (in the list of the clips `clips`). */
  set(clips: readonly string[], rows: readonly RowId[]): void {
    this.owner = clips.join(',');
    this.selected = rows;
    for (const listener of [...this.listeners]) listener();
  }

  /** Calls `listener` whenever the selection changes; returns the function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
