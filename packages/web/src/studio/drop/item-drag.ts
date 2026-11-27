/**
 * The drag of one of the studio's own items (a row of the Media tab, an element of the Elements
 * tab) from its panel to the timeline or the monitor. A drag's data cannot be read before the drop
 * (only its types), and the marks need the item to say what a drop would make, so the page keeps
 * the item of the drag in progress here; files read at the start of the drag (their lengths) are
 * kept with it.
 */

import type { LibraryItem } from '../library/library-add.ts';
import type { LookedFiles } from '../library/place-file.ts';

/**
 * The start of the type the data of an item's drag carries, so that a drag of an item is told from
 * one of files. The type ends with the id of the drag: types are the only part of a drag's data
 * readable while it is over a place, so the id is what tells this window's drag from a stale one
 * or one from another window.
 */
export const ITEM_DRAG_TYPE = 'application/x-ord-item.';

/** The drag in progress. */
export interface ItemDrag {
  /** Tells this drag from any other that carries an item. */
  readonly id: string;
  readonly item: LibraryItem;
  /** What was found out of the file of a Media row: null until it is known (or when it is not a file). */
  looked: LookedFiles | string | null;
}

let active: ItemDrag | null = null;

/** The item being dragged now; null when none is. */
export function activeItemDrag(): ItemDrag | null {
  return active;
}

/**
 * Whether the drag of `data` is the one in progress, of one of the studio's items. A drag that
 * carries an item of another id is not ours: the one remembered here is stale (its row was drawn
 * again mid-drag, so its end never came) and is forgotten.
 */
export function carriesItem(data: DataTransfer | null): boolean {
  const types = data?.types.filter((type) => type.startsWith(ITEM_DRAG_TYPE)) ?? [];
  if (types.length === 0) return false;
  if (active !== null && types.includes(`${ITEM_DRAG_TYPE}${active.id}`)) return true;
  active = null;
  return false;
}

/** Ends the drag (the drop or the end of it, on the window). */
export function endItemDrag(): void {
  active = null;
}

/** Tells this window's drags apart (also from a drag of another window); needs no secure context. */
const WINDOW_PART = Math.random().toString(36).slice(2, 10);
let dragCount = 0;

function nextDragId(): string {
  dragCount += 1;
  return `${WINDOW_PART}-${dragCount}`;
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
  const drag: ItemDrag = { id: nextDragId(), item, looked: null };
  // A drag that began before and never ended is replaced.
  active = drag;
  event.dataTransfer?.setData(`${ITEM_DRAG_TYPE}${drag.id}`, item.kind);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
  void looking?.then(
    (looked) => {
      drag.looked = looked;
    },
    () => undefined,
  );
}
