import { describe, expect, it } from 'vitest';
import { framesFromInputs, generateAutoInputs } from '@ord/core';
import { NATURAL_PRESETS, NATURAL_TUNING_DEFAULTS } from '@ord/core';
import type { AutoCursorStyle, AutoKeyStyle } from '@ord/core';
import { autoFrames } from '../src/playback/auto-frames.ts';
import { makeMap } from './play-helpers.ts';

// A stream with slow hits between: the key styles press differently.
const map = makeMap(
  Array.from({ length: 24 }, (_, k) => {
    const time = 1000 + k * (k % 6 < 4 ? 120 : 400);
    return `${100 + (k % 4) * 90},${120 + (k % 3) * 70},${time + Math.floor(k / 6) * 900},1,0`;
  }),
);

/** Which key each press used, in order. */
function keysOf(frames: ReturnType<typeof autoFrames>): string {
  return frames
    .map((frame) => frame.keys.join('+'))
    .filter((keys, k, all) => k > 0 && keys !== all[k - 1])
    .join(' ');
}

describe("Auto's frames", () => {
  it('pass the chosen cursor and key styles to Auto', () => {
    const frames = (style: AutoCursorStyle, keys: AutoKeyStyle) =>
      autoFrames(map, { style, keys, seed: 1, tuning: NATURAL_TUNING_DEFAULTS });
    for (const keys of ['hybrid', 'single', 'alternate'] as const) {
      expect(frames('natural', keys)).toEqual(
        framesFromInputs(generateAutoInputs(map, { cursor: { style: 'natural', keys } })),
      );
    }
    // The key styles differ in the keys pressed.
    const single = keysOf(frames('natural', 'single'));
    const alternate = keysOf(frames('natural', 'alternate'));
    expect(single).not.toBe(alternate);
    // The other cursor styles have no key styles.
    expect(frames('lazer', 'single')).toEqual(frames('lazer', 'alternate'));
    expect(frames('lazer', 'single')).toEqual(
      framesFromInputs(generateAutoInputs(map, { cursor: { style: 'lazer' } })),
    );
  });

  it('pass the seed and the tuning to the natural cursor', () => {
    const choice = {
      style: 'natural',
      keys: 'hybrid',
      seed: 7,
      tuning: NATURAL_PRESETS.loose,
    } as const;
    expect(autoFrames(map, choice)).toEqual(
      framesFromInputs(generateAutoInputs(map, { cursor: choice })),
    );
    expect(autoFrames(map, choice)).not.toEqual(autoFrames(map, { ...choice, seed: 8 }));
    expect(autoFrames(map, choice)).not.toEqual(
      autoFrames(map, { ...choice, tuning: NATURAL_TUNING_DEFAULTS }),
    );
  });
});
