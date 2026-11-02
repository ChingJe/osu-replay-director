/**
 * Dropping what the library offers on a track of the timeline: a drag from the library carries a
 * `LibraryItem` and the kind of track it goes on (video or audio); the track under the pointer
 * lights up when it is of that kind, and the drop puts the item's clip there at the pointer's
 * time (see `addLibraryItem`).
 */

import { dragData, itemOfDrag, LIBRARY_DRAG_TYPE } from '../library-add.ts';
import type { DropTarget, LibraryItem } from '../library-add.ts';

/** What a drop needs of the timeline. */
export interface LibraryDropHost {
  /** The video time at a pointer's x, on the frame grid. */
  timeAt(clientX: number): number;
  /** The id of the track of `kind` under a pointer's y; null when there is none. */
  laneAt(clientY: number, kind: 'video' | 'audio'): string | null;
  /** Puts `item` on the track `drop` names. */
  drop(item: LibraryItem, drop: DropTarget): void;
}

/** Starts the drag of `item` from the node whose `dragstart` event is `event`. */
export function startLibraryDrag(event: DragEvent, item: LibraryItem): void {
  const { type, data } = dragData(item);
  event.dataTransfer?.setData(type, data);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
}

/** The kind of track a drag in progress goes on; null when it is no library drag. */
function dragKind(event: DragEvent): 'video' | 'audio' | null {
  const types = event.dataTransfer?.types ?? [];
  if (types.includes(`${LIBRARY_DRAG_TYPE}-audio`)) return 'audio';
  if (types.includes(`${LIBRARY_DRAG_TYPE}-video`)) return 'video';
  return null;
}

/** Makes the tracks of `grid` take what the library drags; returns what removes it. */
export function attachLibraryDrop(grid: HTMLElement, host: LibraryDropHost): () => void {
  const abort = new AbortController();
  const listen = { signal: abort.signal };
  const clear = (): void => {
    for (const lane of grid.querySelectorAll('[data-drop]')) lane.removeAttribute('data-drop');
  };
  grid.addEventListener(
    'dragover',
    (event) => {
      const kind = dragKind(event);
      if (kind === null) return;
      const track = host.laneAt(event.clientY, kind);
      clear();
      if (track === null) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      grid.querySelector(`[data-lane="${CSS.escape(track)}"]`)?.setAttribute('data-drop', 'true');
    },
    listen,
  );
  grid.addEventListener(
    'dragleave',
    (event) => {
      if (!grid.contains(event.relatedTarget as Node | null)) clear();
    },
    listen,
  );
  grid.addEventListener(
    'drop',
    (event) => {
      const kind = dragKind(event);
      clear();
      if (kind === null) return;
      const track = host.laneAt(event.clientY, kind);
      const item = itemOfDrag(event.dataTransfer?.getData(`${LIBRARY_DRAG_TYPE}-${kind}`) ?? '');
      if (track === null || item === null) return;
      event.preventDefault();
      host.drop(item, { track, at: host.timeAt(event.clientX) });
    },
    listen,
  );
  return () => abort.abort();
}
