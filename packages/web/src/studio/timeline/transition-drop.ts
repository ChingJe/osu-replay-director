/**
 * Dropping a transition from the Transitions tab on the timeline: a drag carries the kind of
 * transition, and (below) the timeline shows where it may go and what it would play.
 */

import type { TransitionKind } from '@ord/core/edit';

/** The media type a drag of a transition carries (the data is the kind). */
export const TRANSITION_DRAG_TYPE = 'application/x-ord-transition';

/** Starts the drag of a transition of `kind` from the node whose `dragstart` event is `event`. */
export function startTransitionDrag(event: DragEvent, kind: TransitionKind): void {
  event.dataTransfer?.setData(TRANSITION_DRAG_TYPE, kind);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
}

/** The kind a drag carries (null when it is no drag of a transition). */
export function transitionOfDrag(data: string): TransitionKind | null {
  return data === 'crossDissolve' || data === 'dipToBlack' ? data : null;
}
