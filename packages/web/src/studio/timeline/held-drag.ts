/**
 * The drag of the timeline that is under way, from the press to the release. It belongs to the
 * project it was begun in: when another version is opened under it, it is let go of there and
 * then, so that nothing the pointer does after that (nor Esc) reaches the version opened.
 */

import type { StudioState } from '../../project/studio-state.ts';
import type { Drag } from './pointer.ts';

export class HeldDrag {
  private held: { readonly drag: Drag; readonly whose: object } | null = null;
  private readonly state: StudioState;
  private readonly stop: () => void;

  /** `dropped` runs after a drag was let go of because another version was opened. */
  constructor(state: StudioState, dropped: () => void) {
    this.state = state;
    this.stop = state.subscribe(() => {
      if (this.held === null || this.held.whose === state.lineage) return;
      const drag = this.take()!;
      if (drag.drop === undefined) drag.cancel();
      else drag.drop();
      dropped();
    });
  }

  dispose(): void {
    this.stop();
    // The state outlives the screen, and would go on showing the project half-dragged.
    this.take()?.cancel();
  }

  get current(): Drag | null {
    return this.held?.drag ?? null;
  }

  set(drag: Drag | null): void {
    this.held = drag === null ? null : { drag, whose: this.state.lineage };
  }

  /** The drag, which is over with this (released or taken back); null when there is none. */
  take(): Drag | null {
    const drag = this.current;
    this.held = null;
    return drag;
  }
}
