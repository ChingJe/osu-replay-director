/**
 * The clock a scene's pack runs on: a clip shorter than the pack's natural length runs its time
 * faster, reaches the natural length exactly, and exits `out` before the end.
 */
import { sceneClock } from '@ord/core';
import { describe, expect, it } from 'vitest';

describe('the clock of a scene pack', () => {
  const natural = 4200;
  const out = 400;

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
