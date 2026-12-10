import { describe, expect, it } from 'vitest';
import { stableBallPosition } from '../src/rules/stable/ball.ts';
import { sliderOf, makeGame } from './game-helpers.ts';

// Sliders move 0.28 px/ms (see `makeMap`).
const VELOCITY = 0.28;

describe("stable's slider ball", () => {
  it('moves along each straight piece between whole-millisecond times', () => {
    // 200 px: 714.29 ms, one piece from 1000 to 1714 (truncated).
    const slider = sliderOf(makeGame({ hitObjects: ['100,100,1000,2,0,L|300:100,1,200'] }));
    expect(stableBallPosition(slider, 1357)).toEqual({ x: 100 + (200 * 357) / 714, y: 100 });
    // A little ahead of the exact position.
    expect(stableBallPosition(slider, 1357).x).toBeGreaterThan(100 + VELOCITY * 357);
    expect(stableBallPosition(slider, 900)).toEqual({ x: 100, y: 100 });
    expect(stableBallPosition(slider, 1800)).toEqual({ x: 300, y: 100 });
  });

  it('has no position for a time that is not a number, as before', () => {
    // The first piece, read at NaN: a NaN position, not an error.
    const slider = sliderOf(makeGame({ hitObjects: ['100,100,1000,2,0,L|300:100,1,200'] }));
    expect(stableBallPosition(slider, Number.NaN)).toEqual({ x: Number.NaN, y: Number.NaN });
  });

  it('goes back along the pieces on a reversed span', () => {
    // 140 px, two spans of 500 ms: out to 1500, back to 2000.
    const slider = sliderOf(makeGame({ hitObjects: ['100,100,1000,2,0,L|240:100,2,140'] }));
    expect(stableBallPosition(slider, 1250)).toEqual({ x: 170, y: 100 });
    expect(stableBallPosition(slider, 1750)).toEqual({ x: 170, y: 100 });
  });

  it('follows a perfect circle along chords of about 8 px', () => {
    // A half circle of radius 100 around (200, 100), 314.16 px long:
    // trunc(314.16 x 0.125) = 39 chords, each 8.05 px.
    const slider = sliderOf(
      makeGame({ hitObjects: ['100,100,1000,2,0,P|200:0|300:100,1,314.159'] }),
    );
    const step = Math.PI / 39;
    const chord = 2 * 100 * Math.sin(step / 2);
    // The first chord takes trunc(chord / velocity) ms; the ball is then on
    // the first vertex, exactly on the circle.
    const firstEnd = 1000 + Math.trunc(chord / VELOCITY);
    const vertex = stableBallPosition(slider, firstEnd);
    // Going clockwise on screen from the left end (angle pi) over the top.
    expect(vertex.x).toBeCloseTo(200 + 100 * Math.cos(Math.PI + step), 3);
    expect(vertex.y).toBeCloseTo(100 + 100 * Math.sin(Math.PI + step), 3);
    // Halfway along a chord the ball is inside the circle.
    const middle = stableBallPosition(slider, 1000 + Math.trunc(chord / VELOCITY / 2));
    expect(Math.hypot(middle.x - 200, middle.y - 100)).toBeLessThan(100);
  });
});
