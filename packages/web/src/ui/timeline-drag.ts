/**
 * A drag (or click) on the timeline, apart from its DOM: it begins on a press, moves the
 * playback while the primary button is held, and ends when the pointer is released.
 */

/** What a drag of the timeline does. */
export interface ScrubHandlers {
  /** A drag (or click) on the timeline begins, moves to `time`, and ends. */
  scrubStart(): void;
  scrub(time: number): void;
  scrubEnd(): void;
  /** The drag ends instead where it began, playing or paused as before it. */
  scrubTakeBack(): void;
}

/** `PointerEvent.buttons` bit of the primary (left) button. */
const PRIMARY_BUTTON = 1;

export class TimelineDrag {
  private readonly handlers: ScrubHandlers;
  private dragging = false;

  constructor(handlers: ScrubHandlers) {
    this.handlers = handlers;
  }

  get active(): boolean {
    return this.dragging;
  }

  /** The primary button went down at `time`. Returns false when a drag is already going on. */
  press(time: number): boolean {
    if (this.dragging) return false;
    this.dragging = true;
    this.handlers.scrubStart();
    this.handlers.scrub(time);
    return true;
  }

  /**
   * The pointer moved to `time` with `buttons` held (`PointerEvent.buttons`). Without the
   * primary button the drag is over, even if its release was never seen (it happened
   * outside the window, say): the drag ends instead of moving.
   */
  move(time: number, buttons: number): void {
    if (!this.dragging) return;
    if ((buttons & PRIMARY_BUTTON) === 0) {
      this.end();
      return;
    }
    this.handlers.scrub(time);
  }

  /** The drag is over (released, cancelled, or the window lost the focus). */
  end(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.handlers.scrubEnd();
  }

  takeBack(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.handlers.scrubTakeBack();
  }
}
