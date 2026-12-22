/**
 * A drag belongs to the project it was begun in: when another version is opened under it, nothing
 * the pointer does after that may reach that version.
 */

import { holdHalfDone } from '../../project/half-done.ts';
import type { Drag } from './pointer.ts';

export class HeldDrag {
  private held: { readonly drag: Drag; readonly release: () => void } | null = null;
  private readonly dropped: () => void;

  constructor(dropped: () => void) {
    this.dropped = dropped;
  }

  dispose(): void {
    // The state outlives the screen, and would go on showing the project half-dragged.
    this.take()?.cancel();
  }

  get current(): Drag | null {
    return this.held?.drag ?? null;
  }

  set(drag: Drag | null): void {
    this.held?.release();
    if (drag === null) this.held = null;
    else {
      const release = holdHalfDone({
        drop: () => this.drop(),
        leave: () => this.dispose(),
      });
      this.held = { drag, release };
    }
  }

  take(): Drag | null {
    const drag = this.current;
    this.held?.release();
    this.held = null;
    return drag;
  }

  private drop(): void {
    const drag = this.take()!;
    if (drag.drop === undefined) drag.cancel();
    else drag.drop();
    this.dropped();
  }
}
