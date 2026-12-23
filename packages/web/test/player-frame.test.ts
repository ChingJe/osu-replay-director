import { describe, expect, it } from 'vitest';
import { decodedToShow, goesOn, nextDecode, stepAfter } from '../src/render/media/player-frame.ts';

describe('goesOn', () => {
  it('holds for the same frame and up to the range on, not for a frame before', () => {
    expect([0, 1, 120, 121, -1].map((step) => goesOn(500, 500 + step, 120))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('decodedToShow', () => {
  const playing = { shown: 10, held: false, floor: 0, since: 0 };

  it('is the frame handed over last that the clock has reached', () => {
    // Frame 18 is kept from an earlier visit, frame 30 is ahead of the clock.
    const kept = [
      [18, 1],
      [12, 2],
      [14, 3],
      [30, 4],
    ] as const;
    expect(decodedToShow(playing, 20, kept)).toBe(14);
  });

  it('never goes back while the clock goes on', () => {
    expect(decodedToShow(playing, 20, [[9, 5]])).toBeNull();
    expect(decodedToShow(playing, 20, [[10, 5]])).toBeNull();
  });

  it('leaves the frame held through a move of the clock for an earlier one', () => {
    const moved = { shown: 10, held: true, floor: 5, since: 4 };
    expect(decodedToShow(moved, 20, [[6, 5]])).toBe(6);
  });

  it('takes nothing from before the move: not a frame handed over before it, nor one before its place', () => {
    const moved = { shown: 10, held: true, floor: 5, since: 4 };
    const kept = [
      [6, 4],
      [4, 5],
    ] as const;
    expect(decodedToShow(moved, 20, kept)).toBeNull();
  });
});

describe('stepAfter', () => {
  it('fits a step in its time, at most doubled at once, from 6 frames to 60', () => {
    expect(stepAfter(6, 1)).toBe(12);
    expect(stepAfter(20, 100)).toBe(30);
    expect(stepAfter(20, 300)).toBe(10);
    expect(stepAfter(20, 5000)).toBe(6);
    expect(stepAfter(50, 10)).toBe(60);
  });
});

describe('nextDecode', () => {
  const LEAD = 9;
  const LAST = 999;
  const next = (reached: 'asked' | 'step' | 'ahead', step: number, target: number) =>
    nextDecode({ head: 100, reached, step }, target, LEAD, LAST);

  it('is the frame asked for while the decoder keeps up', () => {
    expect(next('asked', 6, 101)).toEqual({ index: 101, reached: 'asked' });
    expect(next('ahead', 6, 106)).toEqual({ index: 106, reached: 'asked' });
    expect(next('asked', 6, 90)).toEqual({ index: 90, reached: 'asked' });
  });

  it('goes on a step at a time far behind the clock, and ahead of it once it is within a step', () => {
    expect(next('asked', 20, 180)).toEqual({ index: 120, reached: 'step' });
    expect(next('step', 40, 110)).toEqual({ index: 119, reached: 'ahead' });
    expect(next('step', 12, 110)).toEqual({ index: 112, reached: 'ahead' });
  });

  it('passes the frames that came out after a step rather than asking for one of them', () => {
    expect(next('step', 6, 102)).toEqual({ index: 106, reached: 'ahead' });
  });

  it('waits for the clock to come to a frame ahead of it', () => {
    expect(next('ahead', 6, 97)).toBeNull();
    expect(next('ahead', 6, 100)).toEqual({ index: 100, reached: 'asked' });
  });

  it('stays within the video', () => {
    expect(nextDecode({ head: 990, reached: 'step', step: 40 }, 997, LEAD, LAST)?.index).toBe(LAST);
  });
});
