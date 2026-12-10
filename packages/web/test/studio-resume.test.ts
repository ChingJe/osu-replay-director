/** The studio puts the playhead back where it was, unless the user moved it first. */
import { describe, expect, it } from 'vitest';
import { resumeWhenReady } from '../src/studio/control/resume.ts';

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
    restoreView: () => void calls.push('view'),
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
    expect(calls).toEqual(['seek 21000', 'play', 'view']);
  });

  it('leaves the playhead to a move made after the preview is ready and before the restore runs', () => {
    const { host, state, calls, frame } = setUp();
    resumeWhenReady(host, 21_000, true);
    state.ready = true;
    state.moved = true;
    frame();
    // The playhead stays where the move put it; the view is still put back.
    expect(calls).toEqual(['view']);
  });

  it('leaves the playhead to a move made while the preview is being made', () => {
    const { host, state, calls, frame } = setUp();
    state.moved = true;
    resumeWhenReady(host, 21_000, false);
    state.ready = true;
    frame();
    expect(calls).toEqual(['view']);
  });

  it('does nothing when the studio closed', () => {
    const { host, state, calls, frame } = setUp();
    resumeWhenReady(host, 21_000, false);
    state.open = false;
    state.ready = true;
    frame();
    expect(calls).toEqual([]);
  });
});
