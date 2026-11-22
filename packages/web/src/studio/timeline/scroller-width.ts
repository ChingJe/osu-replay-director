/**
 * The width of the part of the lanes that is shown (the scroller's `clientWidth`), kept up to
 * date by a `ResizeObserver`. Reading `clientWidth` makes the browser lay the page out first when
 * anything changed since the last layout, and the timeline reads it while it draws, which during a
 * drag is after every pointer move; the width only changes when the window or a panel is resized,
 * which nothing does while a drag goes on.
 */

export class ScrollerWidth {
  private readonly element: HTMLElement;
  /** What the observer reported last; null until it has. */
  private reported: number | null = null;

  /** Watches `element` until `signal` aborts. */
  constructor(element: HTMLElement, signal: AbortSignal) {
    this.element = element;
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      // Read in the observer's own turn, when the layout is up to date: this costs nothing extra.
      this.reported = element.clientWidth;
    });
    observer.observe(element);
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }

  /**
   * The width, px: 0 while the lanes are not shown. With `trusted` (a drag is going on) the
   * observer's last report is taken once there is one for a lane that was shown; otherwise, and
   * when the lanes were not shown at the last report, it is read from the element, which is what
   * is right just after the lanes were resized or shown, before the observer has told.
   */
  read(trusted: boolean): number {
    return trusted && this.reported !== null && this.reported > 0
      ? this.reported
      : this.element.clientWidth;
  }
}
