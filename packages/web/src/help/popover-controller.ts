/**
 * When a "?" popover is open, as a state machine without any DOM: the rules of hover, focus,
 * click, Esc and outside presses, so they can be tested alone. `help-button.ts` feeds it the
 * events of the buttons and popovers and shows or hides what it says.
 *
 * - Pointing at a "?" (a mouse or pen, never a finger) or moving the keyboard focus to it opens
 *   its popover after a short delay; leaving it, and the popover, closes it after a shorter one,
 *   so the pointer can cross the gap between the two.
 * - A click pins the popover: it then stays until Esc, a press elsewhere or another click on its
 *   "?". A popover opened by hovering is not pinned; clicking its "?" pins it.
 * - A pinned popover is never replaced by another "?" being pointed at; a click on another "?"
 *   closes it and opens that one, pinned.
 * - A finger only clicks, so a touch (or the scroll that starts on a "?") opens nothing by itself.
 */

/** How long a "?" has to be pointed at, or focused, before its popover opens, in ms. */
export const HELP_OPEN_DELAY_MS = 300;

/** How long a popover stays open after the pointer left it and its "?", in ms. */
export const HELP_CLOSE_DELAY_MS = 150;

/** The kind of pointer that moved onto a "?" (`PointerEvent.pointerType`). */
export type PointerKind = 'mouse' | 'pen' | 'touch';

/** What the controller asks of its surroundings. */
export interface PopoverHost<Anchor> {
  /** Starts a timer; returns what `clearTimer` takes. */
  setTimer(callback: () => void, ms: number): number;
  clearTimer(timer: number): void;
  /** Shows the popover of `anchor`. */
  show(anchor: Anchor): void;
  /** Hides the popover of `anchor`. */
  hide(anchor: Anchor): void;
}

export class HelpPopoverController<Anchor> {
  private shown: { readonly anchor: Anchor; pinned: boolean } | null = null;
  private opening: { readonly anchor: Anchor; readonly timer: number } | null = null;
  private closing: number | null = null;

  private readonly host: PopoverHost<Anchor>;

  constructor(host: PopoverHost<Anchor>) {
    this.host = host;
  }

  /** The anchor whose popover is open, or null. */
  get open(): Anchor | null {
    return this.shown?.anchor ?? null;
  }

  /** Whether the open popover stays until it is dismissed. */
  get pinned(): boolean {
    return this.shown?.pinned ?? false;
  }

  /** A pointer moved onto `anchor`. */
  pointerEnter(anchor: Anchor, kind: PointerKind): void {
    if (kind === 'touch') return;
    this.pointAt(anchor);
  }

  /** The pointer left `anchor`. */
  pointerLeave(anchor: Anchor): void {
    this.cancelOpening(anchor);
    // Also when a popover of another "?" is still open, waiting to be replaced by this one.
    this.closeLater();
  }

  /** The pointer moved onto the open popover. */
  popoverEnter(): void {
    this.cancelClosing();
  }

  /** The pointer left the open popover. */
  popoverLeave(): void {
    this.closeLater();
  }

  /** A press inside the open popover (to select its text, or press its link) keeps it open. */
  popoverPress(): void {
    this.cancelClosing();
    if (this.shown) this.shown.pinned = true;
  }

  /**
   * `anchor` got the focus; `byKeyboard` is false when a click or tap gave it (the click pins it
   * or the tap opens it, so the focus does not).
   */
  focus(anchor: Anchor, byKeyboard: boolean): void {
    if (byKeyboard) this.pointAt(anchor);
  }

  /** `anchor` lost the focus. */
  blur(anchor: Anchor): void {
    this.cancelOpening(anchor);
    if (this.shown?.anchor === anchor && !this.shown.pinned) this.closeNow();
  }

  /** `anchor` was clicked (or pressed with Enter or Space). */
  click(anchor: Anchor): void {
    this.cancelOpening();
    this.cancelClosing();
    if (this.shown?.anchor === anchor) {
      if (this.shown.pinned) this.closeNow();
      else this.shown.pinned = true;
      return;
    }
    this.closeNow();
    this.display(anchor, true);
  }

  /**
   * Esc was pressed. Returns the anchor whose popover it closed (so the focus can go back to its
   * "?"), or null when there was none to close.
   */
  escape(): Anchor | null {
    const anchor = this.shown?.anchor ?? this.opening?.anchor ?? null;
    this.cancelOpening();
    this.closeNow();
    return anchor;
  }

  /** A press anywhere but on an open popover and its "?". */
  outsidePress(): void {
    this.cancelOpening();
    this.closeNow();
  }

  private pointAt(anchor: Anchor): void {
    this.cancelClosing();
    if (this.shown?.anchor === anchor) return;
    // A popover that was pinned is not displaced by a pointer passing over another "?".
    if (this.shown?.pinned) return;
    if (this.opening?.anchor === anchor) return;
    this.cancelOpening();
    const timer = this.host.setTimer(() => {
      this.opening = null;
      this.closeNow();
      this.display(anchor, false);
    }, HELP_OPEN_DELAY_MS);
    this.opening = { anchor, timer };
  }

  private display(anchor: Anchor, pinned: boolean): void {
    this.shown = { anchor, pinned };
    this.host.show(anchor);
  }

  private closeLater(): void {
    if (this.shown === null || this.shown.pinned || this.closing !== null) return;
    this.closing = this.host.setTimer(() => {
      this.closing = null;
      if (this.shown !== null && !this.shown.pinned) this.closeNow();
    }, HELP_CLOSE_DELAY_MS);
  }

  private closeNow(): void {
    this.cancelClosing();
    const shown = this.shown;
    if (shown === null) return;
    this.shown = null;
    this.host.hide(shown.anchor);
  }

  private cancelClosing(): void {
    if (this.closing === null) return;
    this.host.clearTimer(this.closing);
    this.closing = null;
  }

  /** Stops a pending open; of `anchor` only when given. */
  private cancelOpening(anchor?: Anchor): void {
    if (this.opening === null) return;
    if (anchor !== undefined && this.opening.anchor !== anchor) return;
    this.host.clearTimer(this.opening.timer);
    this.opening = null;
  }
}
