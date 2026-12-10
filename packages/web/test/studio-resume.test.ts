/** The studio puts the playhead back where it was, unless the user moved it first. */
import { describe, expect, it } from 'vitest';
import { restoreViewWhenLaidOut, resumeWhenReady } from '../src/studio/control/resume.ts';

function setUp() {
  const calls: string[] = [];
  const queue: Array<() => void> = [];
  const state = { open: true, ready: false, moved: false };
  const host = {
    isOpen: () => state.open,
    isReady: () => state.ready,
    moved: () => state.moved,
    seek: (ms: number) => void calls.push(`seek ${ms}`),
    play: () => void calls.push('play'),
    finished: () => void calls.push('finished'),
    later: (callback: () => void) => void queue.push(callback),
  };
  const frame = (): void => queue.shift()?.();
  return { host, state, calls, frame };
}

describe('putting the playhead back', () => {
  it('seeks and plays once the preview is ready', () => {
    const { host, state, calls, frame } = setUp();
    resumeWhenReady(host, 21_000, true);
    expect(calls).toEqual([]);
    state.ready = true;
    frame();
    expect(calls).toEqual(['seek 21000', 'play', 'finished']);
  });

  it('leaves the playhead to a move made after the preview is ready and before the restore runs', () => {
    const { host, state, calls, frame } = setUp();
    resumeWhenReady(host, 21_000, true);
    state.ready = true;
    state.moved = true;
    frame();
    // The playhead stays where the move put it.
    expect(calls).toEqual(['finished']);
  });

  it('leaves the playhead to a move made while the preview is being made', () => {
    const { host, state, calls, frame } = setUp();
    state.moved = true;
    resumeWhenReady(host, 21_000, false);
    state.ready = true;
    frame();
    expect(calls).toEqual(['finished']);
  });

  it('does nothing when the studio closed, and says it is over', () => {
    const { host, state, calls, frame } = setUp();
    resumeWhenReady(host, 21_000, false);
    state.open = false;
    state.ready = true;
    frame();
    expect(calls).toEqual(['finished']);
  });
});

describe('putting the view back', () => {
  function viewSetUp(widthAfter: number) {
    const queue: Array<() => void> = [];
    const state = { open: true, tries: 0, finished: 0 };
    const host = {
      isOpen: () => state.open,
      apply: () => ++state.tries > widthAfter,
      later: (callback: () => void) => void queue.push(callback),
      finished: () => void state.finished++,
    };
    return { host, state, frame: () => queue.shift()?.() };
  }

  it('tries again on the next frame until the lanes have a width', () => {
    const { host, state, frame } = viewSetUp(2);
    restoreViewWhenLaidOut(host);
    expect(state.finished).toBe(0);
    frame();
    expect(state.finished).toBe(0);
    frame();
    expect(state.tries).toBe(3);
    expect(state.finished).toBe(1);
  });

  it('gives up when the studio closed', () => {
    const { host, state, frame } = viewSetUp(5);
    restoreViewWhenLaidOut(host);
    state.open = false;
    frame();
    expect(state.finished).toBe(1);
  });
});

describe('a studio taken down while a restore is pending', () => {
  it('ends both restores and calls nothing on it', () => {
    const queue: Array<() => void> = [];
    const calls: string[] = [];
    const state = { alive: true };
    const later = (callback: () => void): void => void queue.push(callback);
    resumeWhenReady(
      {
        isOpen: () => state.alive,
        isReady: () => false,
        moved: () => false,
        seek: () => void calls.push('seek'),
        play: () => void calls.push('play'),
        finished: () => void calls.push('placed'),
        later,
      },
      1,
      true,
    );
    restoreViewWhenLaidOut({
      isOpen: () => state.alive,
      apply: () => {
        calls.push('apply');
        return false;
      },
      later,
      finished: () => void calls.push('viewed'),
    });
    expect(calls).toEqual(['apply']);
    state.alive = false;
    while (queue.length > 0) queue.shift()!();
    expect(calls).toEqual(['apply', 'placed', 'viewed']);
  });
});
