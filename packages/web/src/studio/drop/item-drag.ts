/**
 * The drag of one of the studio's own items (a row of the Media tab, an element of the Elements
 * tab) from its panel to the timeline or the monitor. A drag's data cannot be read before the drop
 * (only its types), and the marks need the item to say what a drop would make, so the page keeps
 * the item of the drag in progress here; files read at the start of the drag (their lengths) are
 * kept with it.
 */

import type { LibraryItem } from '../library-add.ts';
import type { LookedFiles } from '../place-file.ts';

/** The type the data of an item's drag carries, so that a drag of an item is told from one of files. */
export const ITEM_DRAG_TYPE = 'application/x-ord-item';

/** The drag in progress. */
export interface ItemDrag {
  readonly item: LibraryItem;
  /** What was found out of the file of a Media row: null until it is known (or when it is not a file). */
  looked: LookedFiles | string | null;
}

let active: ItemDrag | null = null;

/** The item being dragged now; null when none is. */
export function activeItemDrag(): ItemDrag | null {
  return active;
}

/** Whether a drag in progress carries one of the studio's items. */
export function carriesItem(data: DataTransfer | null): boolean {
  return active !== null && (data?.types.includes(ITEM_DRAG_TYPE) ?? false);
}

/** Ends the drag (the drop or the end of it, on the window). */
export function endItemDrag(): void {
  active = null;
}

/**
 * Starts the drag of `item` from the node whose `dragstart` event is `event`. `looking` is the
 * reading of the file of a Media row, whose answer is kept for the marks.
 */
export function startItemDrag(
  event: DragEvent,
  item: LibraryItem,
  looking: Promise<LookedFiles | string> | null,
): void {
  const drag: ItemDrag = { item, looked: null };
  active = drag;
  event.dataTransfer?.setData(ITEM_DRAG_TYPE, item.kind);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
  void looking?.then(
    (looked) => {
      drag.looked = looked;
    },
    () => undefined,
  );
}
