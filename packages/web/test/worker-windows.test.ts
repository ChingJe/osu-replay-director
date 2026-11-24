/**
 * The page's book of the windows the mix worker holds: which go when a sound has too many, when
 * all are over the budget (never those of the latest round), and with a sound that is forgotten.
 */
import { describe, expect, it } from 'vitest';
import { WorkerWindows } from '../src/studio/preview/worker-windows.ts';

const KEY = 'a';

/** A book with room for `windows` windows of 10 bytes (and `perSound` of one sound). */
function book(windows: number, perSound = 100): WorkerWindows {
  return new WorkerWindows(perSound, () => windows * 10);
}

describe('the windows the worker is counted to hold', () => {
  it('tells which windows the worker lacks, and counts their bytes', () => {
    const windows = book(10);
    expect(windows.need(KEY, 0, 10)).toBe(true);
    expect(windows.need(KEY, 0, 10)).toBe(false);
    expect(windows.need(KEY, 1, 10)).toBe(true);
    expect(windows.bytes).toBe(20);
    expect(windows.holds(KEY, 1)).toBe(true);
    windows.lost(KEY, 1);
    expect(windows.holds(KEY, 1)).toBe(false);
    expect(windows.bytes).toBe(10);
  });

  it('lets go of the least recently needed first when a sound has too many', () => {
    const windows = book(100, 3);
    for (const window of [0, 1, 2, 3]) windows.need(KEY, window, 10);
    windows.need(KEY, 0, 10);
    expect(windows.trim()).toEqual(new Map([[KEY, [1]]]));
    expect(windows.windowsOf(KEY)).toEqual([2, 3, 0]);
  });

  it('lets go of the oldest of all the sounds while over the budget, keeping the latest round', () => {
    const windows = book(3);
    windows.need('a', 0, 10);
    windows.need('b', 0, 10);
    windows.beginRound();
    windows.need('a', 1, 10);
    windows.need('b', 1, 10);
    windows.need('b', 2, 10);
    // Five windows, room for three: the two of the earlier round go, oldest first.
    expect(windows.trim()).toEqual(
      new Map([
        ['a', [0]],
        ['b', [0]],
      ]),
    );
    expect(windows.bytes).toBe(30);
    // Over the budget by the latest round alone: nothing more goes.
    expect(book(1).trim()).toEqual(new Map());
    const tight = book(1);
    tight.beginRound();
    tight.need('a', 0, 10);
    tight.need('a', 1, 10);
    expect(tight.trim()).toEqual(new Map());
    expect(tight.bytes).toBe(20);
  });

  it('forgets a sound with its windows, and does not know it any more', () => {
    const windows = book(10);
    windows.announce(KEY);
    windows.need(KEY, 0, 10);
    windows.need('b', 0, 10);
    windows.forget(KEY);
    expect(windows.knows(KEY)).toBe(false);
    expect(windows.bytes).toBe(10);
    expect(windows.need(KEY, 0, 10)).toBe(true);
  });
});
