/**
 * The width of the part of the lanes that is shown (the scroller's `clientWidth`), kept up to
 * date by a `ResizeObserver`. Reading `clientWidth` makes the browser lay the page out first when
 * anything changed since the last layout, and the timeline reads it while it draws, which during a
 * drag is after every pointer move; the width only changes when the window or a panel is resized.
 */

export class ScrollerWidth {
  private readonly element: HTMLElement;
  /** What the observer reported last; null until it has (the element is read directly until then). */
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

  /** The width, px: 0 while the lanes are not shown (hidden or not in the page yet). */
  get value(): number {
    return this.reported ?? this.element.clientWidth;
  }
}
