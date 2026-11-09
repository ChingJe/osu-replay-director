/**
 * The timeline's following of the playhead: a page turns when playback reaches the edge, a jump to
 * a time out of view centres it, a drag never scrolls, and scrolling by hand pauses the following
 * until a jump or the next start of playback.
 */
import { describe, expect, it } from 'vitest';
import { FollowState, playheadVisible, revealScroll } from '../src/studio/timeline/follow.ts';
import type { ScrollView } from '../src/studio/timeline/follow.ts';

const VIEW: ScrollView = { scrollLeft: 1000, width: 800, headW: 232 };

describe('playheadVisible', () => {
  it('is false over the head column and true in the lanes', () => {
    expect(playheadVisible(1000 + 231, VIEW)).toBe(false);
    expect(playheadVisible(1000 + 232, VIEW)).toBe(true);
    expect(playheadVisible(1000 + 800, VIEW)).toBe(true);
    expect(playheadVisible(1000 + 801, VIEW)).toBe(false);
  });
});

describe('revealScroll', () => {
  it('does nothing while the playhead is in view', () => {
    expect(revealScroll(1500, VIEW, 'play')).toBeNull();
    expect(revealScroll(1500, VIEW, 'jump')).toBeNull();
  });

  it('turns a page when playback passes the right edge, so the playhead starts the new page', () => {
    const left = revealScroll(1805, VIEW, 'play')!;
    expect(left).toBe(1805 - 232 - 24);
    expect(playheadVisible(1805, { ...VIEW, scrollLeft: left })).toBe(true);
    // A page, not a step: the playhead has most of the width ahead of it.
    expect(1805 - left - 232).toBeLessThan(40);
  });

  it('turns a page back when playback wraps to a time before the part shown', () => {
    expect(revealScroll(1100, VIEW, 'play')).toBe(1100 - 232 - 24);
  });

  it('centres a jump to a time out of view, and never scrolls past the start', () => {
    const left = revealScroll(5000, VIEW, 'jump')!;
    const centre = left + 232 + (800 - 232) / 2;
    expect(Math.abs(centre - 5000)).toBeLessThanOrEqual(1);
    expect(revealScroll(100, VIEW, 'jump')).toBe(0);
  });

  it('never scrolls for a drag', () => {
    expect(revealScroll(5000, VIEW, 'drag')).toBeNull();
  });
});

describe('FollowState', () => {
  it('pauses on a scroll by hand until a jump or a start of playback', () => {
    const follow = new FollowState();
    expect(follow.follows('play')).toBe(true);
    follow.scrolledByHand();
    expect(follow.follows('play')).toBe(false);
    expect(follow.follows('drag')).toBe(false);
    expect(follow.follows('jump')).toBe(true);
    expect(follow.follows('play')).toBe(true);
    follow.scrolledByHand();
    expect(follow.follows('start')).toBe(true);
    expect(follow.follows('play')).toBe(true);
  });

  it('keeps the pause through a drag', () => {
    const follow = new FollowState();
    follow.scrolledByHand();
    follow.follows('drag');
    expect(follow.follows('play')).toBe(false);
  });

  it('goes on again when it is resumed (a zoom from the toolbar)', () => {
    const follow = new FollowState();
    follow.scrolledByHand();
    follow.resume();
    expect(follow.follows('play')).toBe(true);
  });
});
