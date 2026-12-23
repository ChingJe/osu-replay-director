import { describe, expect, it } from 'vitest';
import { decodedToShow, goesOn } from '../src/render/media/player-frame.ts';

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
