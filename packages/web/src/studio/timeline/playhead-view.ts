/**
 * The playhead's line on the lanes: where it is drawn (over the lanes only, never over the head
 * column, and not at all while it is out of the part shown) and the scrolling that keeps it in view.
 */

import { AXIS_PAD } from './axis.ts';
import { FollowState, playheadVisible, revealScroll } from './follow.ts';
import type { Reveal, ScrollView } from './follow.ts';
import { HEAD_W } from './view.ts';

export class PlayheadView {
  readonly line: HTMLElement;
  /** The playhead, video ms. */
  time = 0;
  private readonly scroller: HTMLElement;
  private readonly pxPerMs: () => number;
  private readonly scrolled: () => void;
  private readonly following = new FollowState();
  /** The scrollLeft the last scrolling of our own left, to tell it from the user's. */
  private ownScroll: number | null = null;

  /** `scrolled` is called after the lanes were scrolled to the playhead. */
  constructor(
    line: HTMLElement,
    scroller: HTMLElement,
    pxPerMs: () => number,
    scrolled: () => void,
  ) {
    this.line = line;
    this.scroller = scroller;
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

  /** The scroller scrolled: scrolling that is not our own is the user's, and the following waits. */
  onScroll(): void {
    if (this.ownScroll === this.scroller.scrollLeft) this.ownScroll = null;
    else this.following.scrolledByHand();
    this.place();
  }

  /** The line is drawn at the playhead, or hidden when the lanes do not show it. */
  place(): void {
    if (this.pxPerMs() === 0) return;
    const x = this.x();
    this.line.style.left = `${x}px`;
    this.line.hidden = this.scroller.clientWidth > 0 && !playheadVisible(x, this.view());
  }

  private x(): number {
    return HEAD_W + AXIS_PAD + this.time * this.pxPerMs();
  }

  private view(): ScrollView {
    return {
      scrollLeft: this.scroller.scrollLeft,
      width: this.scroller.clientWidth,
      headW: HEAD_W,
    };
  }

  private scrollTo(how: Reveal): void {
    if (this.scroller.clientWidth === 0) return;
    const left = revealScroll(this.x(), this.view(), how);
    if (left === null) return;
    const before = this.scroller.scrollLeft;
    this.scroller.scrollLeft = left;
    // Only a scroll that really happened sends an event to tell ours from the user's.
    this.ownScroll = this.scroller.scrollLeft === before ? null : this.scroller.scrollLeft;
    this.scrolled();
  }
}
