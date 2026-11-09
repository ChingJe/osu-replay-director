/**
 * Keeping the playhead in view as an editor's "page scroll" does: while the video plays, the lanes
 * turn a page when the playhead reaches the edge of the part shown; a jump to a time that is out of
 * view brings it in. Scrolling by hand pauses the following until the next jump or the next start
 * of playback.
 */

/** The part of the scroller the lanes are visible in (the head column is not part of it). */
export interface ScrollView {
  /** The scroller's scrollLeft, px. */
  readonly scrollLeft: number;
  /** The scroller's width, px. */
  readonly width: number;
  /** The width of the head column that stays at the left edge, px. */
  readonly headW: number;
}

/** How far from the left edge of the lanes a turned page puts the playhead, px. */
const PAGE_MARGIN = 24;

/** Whether the playhead at `x` (px in the scrolled content) is inside the lanes shown. */
export function playheadVisible(x: number, view: ScrollView): boolean {
  return x >= view.scrollLeft + view.headW && x <= view.scrollLeft + view.width;
}

/** What brought the playhead to a time. */
export type Reveal =
  /** A jump (a click, a key, a seek): it also resumes the following. */
  | 'jump'
  /** The start of playback: resumes the following. */
  | 'start'
  /** A frame of playback. */
  | 'play'
  /** The playhead dragged by hand (it never scrolls under the pointer). */
  | 'drag';

/**
 * The scrollLeft that brings the playhead at `x` into view, or null when it is where it should be.
 * A jump centres the playhead in the lanes; playback turns a page, so that the playhead is at the
 * left of the next one.
 */
export function revealScroll(x: number, view: ScrollView, how: Reveal): number | null {
  if (how === 'drag' || playheadVisible(x, view)) return null;
  const shown = view.width - view.headW;
  const target = how === 'jump' ? x - view.headW - shown / 2 : x - view.headW - PAGE_MARGIN;
  const left = Math.max(0, Math.round(target));
  return left === view.scrollLeft ? null : left;
}

/** Whether the timeline follows the playhead now: the user's scrolling pauses it. */
export class FollowState {
  private paused = false;

  /** The user scrolled by hand. */
  scrolledByHand(): void {
    this.paused = true;
  }

  /** The following goes on again (the user zoomed from the toolbar or a shortcut). */
  resume(): void {
    this.paused = false;
  }

  /**
   * Whether the playhead brought to a time by `how` is to be scrolled into view: a jump or a start
   * of playback resumes the following first.
   */
  follows(how: Reveal): boolean {
    if (how === 'drag') return false;
    if (how !== 'play') this.paused = false;
    return !this.paused;
  }
}
