/**
 * The clock a scene's pack runs on is bit for bit the time the card scenes run on: a pack's
 * animation progress is computed from `scene.time`, so a last-digit difference here would move
 * sub-pixel positions of a pack against the same scene drawn by the card renderer.
 */
import { sceneClock } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { templateTime } from '../src/scenes/scene-timing.ts';

describe('the clock of a scene pack against the card renderer', () => {
  const natural = 4200;
  const out = 400;

  it('gives the same time as `templateTime` over a dense grid of moments and lengths', () => {
    let compared = 0;
    for (let length = 1; length <= 6000; length += 7) {
      for (let step = 0; step <= 40; step += 1) {
        // Moments that are not whole milliseconds, as the preview and the export produce them.
        const time = (length * step) / 40 + (step % 3) * 0.37;
        const clock = sceneClock({ natural, out }, time, length);
        expect(clock.time).toBe(templateTime(time, length, natural));
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(30_000);
  });

  it('gives a compressed clip exactly the natural length, and a clip with none its own', () => {
    // 4153 and 4195 are lengths where `length * (natural / length)` is not exactly `natural`.
    for (const length of [1, 999, 3001, 4153, 4195, 4199.5]) {
      expect(sceneClock({ natural, out }, 0, length).length).toBe(natural);
    }
    expect(sceneClock({ natural, out }, 0, natural).length).toBe(natural);
    expect(sceneClock({ natural, out }, 0, 0).length).toBe(0);
  });

  it('exits `out` before the end of the clip, worked out the way the time is', () => {
    for (let length = 1; length < natural; length += 1) {
      const exitAt = sceneClock({ natural, out }, 0, length).exitAt;
      expect(exitAt).toBe(Math.max(0, ((length - out) * natural) / length));
    }
  });

  it('reaches the end of the clip at the last moment of a compressed clip', () => {
    for (const length of [1, 777, 2500, 4199]) {
      const clock = sceneClock({ natural, out }, length, length);
      expect(clock.time).toBeGreaterThanOrEqual(clock.length);
    }
  });
});
