/**
 * The playhead's line on the lanes: where it is drawn (over the lanes only, never over the head
 * column, and not at all while it is out of the part shown) and the scrolling that keeps it in view.
 */

import { AXIS_PAD, zoomAnchorX } from './axis.ts';
import { FollowState, playheadVisible, revealScroll } from './follow.ts';
import type { Reveal, ScrollView } from './follow.ts';
import { HEAD_W } from './view.ts';

export class PlayheadView {
  readonly line: HTMLElement;
  /** The playhead, video ms. */
  time = 0;
  private readonly scroller: HTMLElement;
  /** The scroller's width, px (`ScrollerWidth`: read without a layout). */
  private readonly scrollerWidth: () => number;
  private readonly pxPerMs: () => number;
  private readonly scrolled: () => void;
  private readonly following = new FollowState();
  /** The scrollLeft the last scrolling of our own left, to tell it from the user's. */
  private ownScroll: number | null = null;
  /** Until when (`performance.now`) a scroll is taken to be the user's: a wheel or touch just was. */
  private userUntil = 0;
  /** Whether the user holds a scrollbar (dragging it scrolls until it is let go). */
  private scrollbarHeld = false;

  /** `scrolled` is called after the lanes were scrolled to the playhead. */
  constructor(
    line: HTMLElement,
    scroller: HTMLElement,
    scrollerWidth: () => number,
    pxPerMs: () => number,
    scrolled: () => void,
  ) {
    this.line = line;
    this.scroller = scroller;
    this.scrollerWidth = scrollerWidth;
    this.pxPerMs = pxPerMs;
    this.scrolled = scrolled;
  }

  /**
   * The playhead moves to video time `ms`; `how` tells whether the lanes scroll to keep it in view
   * (a jump centres it, playback turns a page, a drag never scrolls).
   */
  move(ms: number, how: Reveal): void {
    this.time = ms;
    if (this.pxPerMs() !== 0 && this.following.follows(how)) this.scrollTo(how);
    this.place();
  }

  /** The lanes follow the playhead again, though the user scrolled by hand before. */
  resumeFollowing(): void {
    this.following.resume();
  }

  /**
   * The user is scrolling by hand (a wheel turned, a finger moved): the scrolls that follow within
   * `ms` are theirs. Zooming and the browser's own clamping scroll the lanes too, and are not.
   */
  userScrolling(ms = 250): void {
    this.userUntil = performance.now() + ms;
  }

  /**
   * Listens for what the user scrolls with: the wheel (Ctrl with it zooms), a finger, and a
   * scrollbar pressed and dragged, until `signal` aborts.
   */
  watchUser(signal: AbortSignal): void {
    const { scroller } = this;
    scroller.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey) this.userScrolling();
      },
      { signal, passive: true },
    );
    for (const type of ['touchstart', 'touchmove'] as const) {
      scroller.addEventListener(type, () => this.userScrolling(), { signal, passive: true });
    }
    scroller.addEventListener(
      'pointerdown',
      (event) => {
        const box = scroller.getBoundingClientRect();
        // The scrollbars lie beyond the part of the scroller that has content.
        const onBar =
          event.target === scroller &&
          (event.clientX >= box.left + scroller.clientWidth ||
            event.clientY >= box.top + scroller.clientHeight);
        if (onBar) this.scrollbarHeld = true;
      },
      { signal },
    );
    window.addEventListener('pointerup', () => (this.scrollbarHeld = false), { signal });
  }

  /**
   * The scroller scrolled: only the user's own scrolling (see {@link userScrolling}) makes the
   * following wait; ours, a zoom's and a clamp's do not.
   */
  onScroll(): void {
    if (this.ownScroll === this.scroller.scrollLeft) this.ownScroll = null;
    else if (this.scrollbarHeld || performance.now() < this.userUntil) {
      this.following.scrolledByHand();
    }
    this.place();
  }

  /**
   * The line is drawn at the playhead, or hidden when the lanes do not show it. `scrollLeft` is
   * where the lanes are scrolled, when the caller read it already: reading it makes the browser lay
   * the page out first if anything was changed, which the timeline's draw does just before.
   */
  place(scrollLeft: number = this.scroller.scrollLeft): void {
    if (this.pxPerMs() === 0) return;
    const x = this.x();
    this.line.style.left = `${x}px`;
    this.line.hidden = this.scrollerWidth() > 0 && !playheadVisible(x, this.view(scrollLeft));
  }

  /** The pointer x (client px) a zoom around the playhead keeps still (see `zoomAnchorX`). */
  anchorX(): number {
    const view = this.view();
    const left = this.scroller.getBoundingClientRect().left;
    return left + zoomAnchorX(this.x(), view) - view.scrollLeft;
  }

  private x(): number {
    return HEAD_W + AXIS_PAD + this.time * this.pxPerMs();
  }

  private view(scrollLeft: number = this.scroller.scrollLeft): ScrollView {
    return { scrollLeft, width: this.scrollerWidth(), headW: HEAD_W };
  }

  private scrollTo(how: Reveal): void {
    if (this.scrollerWidth() === 0) return;
    const left = revealScroll(this.x(), this.view(), how);
    if (left === null) return;
    const before = this.scroller.scrollLeft;
    this.scroller.scrollLeft = left;
    // Only a scroll that really happened sends an event to tell ours from the user's.
    this.ownScroll = this.scroller.scrollLeft === before ? null : this.scroller.scrollLeft;
    this.scrolled();
  }
}
