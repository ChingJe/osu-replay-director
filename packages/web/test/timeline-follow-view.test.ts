/**
 * What keeps the timeline following the playhead and what pauses it: only the user's own scrolling
 * (a wheel, a finger, a scrollbar) does, not a zoom's scroll or a clamp; a press on the ruler or a
 * lane is a jump that resumes it, and the moves of a drag after it never scroll.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudioPlayhead } from '../src/studio/control/playhead.ts';
import { videoTimeOfBeatmap } from '../src/studio/timeline/playhead.ts';
import { PlayheadView } from '../src/studio/timeline/playhead-view.ts';
import type { Reveal } from '../src/studio/timeline/follow.ts';
import { HEAD_W } from '../src/studio/timeline/view.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

/** A scroller of 1000 px, a line, and a view that scrolls by `pxPerMs` = 1. */
function view() {
  const scroller = { scrollLeft: 0, clientWidth: 1000 };
  const line = { style: { left: '' }, hidden: false };
  const scrolled = vi.fn();
  const target = new PlayheadView(
    line as unknown as HTMLElement,
    scroller as unknown as HTMLElement,
    () => scroller.clientWidth,
    () => 1,
    scrolled,
  );
  /** The scroller scrolled by itself (the event follows what changed `scrollLeft`). */
  const scrollTo = (left: number): void => {
    scroller.scrollLeft = left;
    target.onScroll();
  };
  return { scroller, line, target, scrollTo, scrolled };
}

beforeEach(() => {
  vi.stubGlobal('performance', { now: () => now });
});
afterEach(() => vi.unstubAllGlobals());
let now = 0;

describe('the playhead view', () => {
  it('turns a page when playback passes the edge', () => {
    const { scroller, target } = view();
    target.move(HEAD_W + 100, 'play');
    expect(scroller.scrollLeft).toBe(0);
    target.move(2000, 'play');
    expect(scroller.scrollLeft).toBeGreaterThan(900);
  });

  it('keeps following through scrolls that are not the user’s (a zoom, a clamp)', () => {
    const { scroller, target, scrollTo } = view();
    target.move(2000, 'play');
    const first = scroller.scrollLeft;
    // The zoom moved the lanes, and the browser clamped them: no wheel, finger or scrollbar.
    scrollTo(first + 300);
    scrollTo(first - 50);
    target.move(5000, 'play');
    expect(scroller.scrollLeft).toBeGreaterThan(4000);
  });

  it('stops following after the user scrolls by hand, until a jump or a start', () => {
    const { scroller, target, scrollTo } = view();
    target.move(2000, 'play');
    now = 1000;
    target.userScrolling();
    scrollTo(5);
    const held = scroller.scrollLeft;
    target.move(6000, 'play');
    expect(scroller.scrollLeft).toBe(held);
    target.move(6000, 'jump');
    expect(scroller.scrollLeft).toBeGreaterThan(5000);
    // Again, then a start of playback.
    now = 2000;
    target.userScrolling();
    scrollTo(5);
    target.move(9000, 'play');
    expect(scroller.scrollLeft).toBe(5);
    target.move(9000, 'start');
    expect(scroller.scrollLeft).toBeGreaterThan(8000);
  });

  it('counts only the scrolls just after a wheel, and those while a scrollbar is held', () => {
    const { scroller, target, scrollTo } = view();
    now = 1000;
    target.userScrolling(250);
    now = 1400;
    // Too late: this scroll is not the wheel's.
    scrollTo(10);
    target.move(3000, 'play');
    expect(scroller.scrollLeft).toBeGreaterThan(2000);
    const signal = new AbortController();
    const pointer = new EventTarget();
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    Object.assign(scroller, {
      addEventListener: pointer.addEventListener.bind(pointer),
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      clientHeight: 300,
    });
    target.watchUser(signal.signal);
    const down = Object.assign(new Event('pointerdown'), { clientX: 1010, clientY: 100 });
    Object.defineProperty(down, 'target', { value: scroller });
    pointer.dispatchEvent(down);
    scrollTo(20);
    target.move(8000, 'play');
    expect(scroller.scrollLeft).toBe(20);
    win.dispatchEvent(new Event('pointerup'));
    vi.unstubAllGlobals();
    vi.stubGlobal('performance', { now: () => now });
    signal.abort();
  });
});

describe('the studio playhead', () => {
  function playhead(preview: { seek(ms: number): void } | null = null) {
    const calls: { ms: number; how: Reveal }[] = [];
    const state = newState({
      timeline: newTimeline(undefined, FACTS),
      inOut: { in: null, out: null },
    } as StudioProject);
    const result = new StudioPlayhead({
      state,
      plans: { at: () => null } as never,
      controller: { moveSessionTo: () => {} },
      preview: () =>
        preview === null
          ? null
          : { seek: (ms: number) => preview.seek(ms), time: 0, playing: false },
      setPlayhead: (ms, how) => calls.push({ ms, how }),
    });
    return { result, calls, state };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('takes the press that begins a placement as a jump, and the moves after it as a drag', () => {
    const { result, calls } = playhead();
    result.scrubStart();
    result.scrubMove(1000);
    result.scrubMove(1200);
    result.scrubMove(1400);
    expect(calls.map((call) => call.how)).toEqual(['jump', 'drag', 'drag']);
    // The next press is a jump again.
    result.scrubStart();
    result.scrubMove(500);
    expect(calls.at(-1)?.how).toBe('jump');
    result.dispose();
  });

  it('goes back to where a placement began, without scrolling the lanes', () => {
    const seen: number[] = [];
    const { result, calls } = playhead({ seek: (ms) => seen.push(ms) });
    result.seek(1000);
    result.scrubStart();
    result.scrubMove(1500);
    result.scrubMove(1800);
    result.scrubTakeBack();
    expect(result.time).toBe(1000);
    expect(seen.at(-1)).toBe(1000);
    expect(calls.at(-1)).toEqual({ ms: 1000, how: 'drag' });
    result.dispose();
  });

  it('hands the preview the playhead the user moved while it was being made, not the player’s', () => {
    const seen: number[] = [];
    const { result } = playhead({ seek: (ms) => seen.push(ms) });
    // The studio opens with the playhead where the player is (the preview is not there yet).
    result.fromPlayer(1000);
    // A click puts the playhead elsewhere before the preview is ready.
    result.seek(2000);
    seen.length = 0;
    result.adoptPlayer(1000);
    expect(result.time).toBe(2000);
    expect(seen).toEqual([2000]);
    result.dispose();
  });

  it('counts the playhead as unmoved when the studio opens, even with the player outside every play', () => {
    const seen: number[] = [];
    const { result, state } = playhead({ seek: (ms) => seen.push(ms) });
    // The studio was open before: the playhead was moved, then it closed.
    result.seek(2000);
    // It opens again with the player where no play is.
    result.fromPlayer(9_999_999);
    seen.length = 0;
    result.adoptPlayer(1500);
    expect(result.time).toBe(videoTimeOfBeatmap(state.timeline, 1500));
    result.dispose();
  });

  it('puts the playhead where the player is when it was not moved', () => {
    const seen: number[] = [];
    const { result, state } = playhead({ seek: (ms) => seen.push(ms) });
    result.fromPlayer(1000);
    seen.length = 0;
    result.adoptPlayer(1500);
    expect(result.time).toBe(videoTimeOfBeatmap(state.timeline, 1500));
    expect(seen).toHaveLength(1);
    result.dispose();
  });
});
