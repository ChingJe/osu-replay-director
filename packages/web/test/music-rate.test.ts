import { describe, expect, it } from 'vitest';
import { clockRate } from '@ord/core';
import type { AppliedMod } from '@ord/core';
import { musicPitch } from '../src/audio/music-rate.ts';

/** The music's rate and pitch for `mods`. */
function speedOf(mods: AppliedMod[]): [rate: number, pitch: number] {
  return [clockRate(mods), musicPitch(mods)];
}

describe('musicPitch', () => {
  it('keeps the pitch without a speed mod', () => {
    expect(speedOf([])).toEqual([1, 1]);
    expect(speedOf([{ acronym: 'HD' }, { acronym: 'HR' }])).toEqual([1, 1]);
  });

  it('keeps the pitch with Double Time and Half Time, at any speed', () => {
    expect(speedOf([{ acronym: 'DT' }])).toEqual([1.5, 1]);
    expect(speedOf([{ acronym: 'HT' }])).toEqual([0.75, 1]);
    expect(speedOf([{ acronym: 'dt', settings: { speed_change: 1.3 } }])).toEqual([1.3, 1]);
    expect(speedOf([{ acronym: 'HT', settings: { speed_change: 0.6 } }])).toEqual([0.6, 1]);
  });

  it("follows the speed with lazer's adjust_pitch on", () => {
    expect(speedOf([{ acronym: 'DT', settings: { adjust_pitch: true } }])).toEqual([1.5, 1.5]);
    expect(
      speedOf([{ acronym: 'HT', settings: { speed_change: 0.6, adjust_pitch: true } }]),
    ).toEqual([0.6, 0.6]);
    expect(speedOf([{ acronym: 'DT', settings: { adjust_pitch: false } }])).toEqual([1.5, 1]);
    // Clamped like the speed itself.
    expect(speedOf([{ acronym: 'DT', settings: { speed_change: 5, adjust_pitch: true } }])).toEqual(
      [2, 2],
    );
  });

  it('raises the pitch with Nightcore and lowers it with Daycore by their default speed', () => {
    expect(speedOf([{ acronym: 'NC' }])).toEqual([1.5, 1.5]);
    expect(speedOf([{ acronym: 'DC' }])).toEqual([0.75, 0.75]);
    // Another speed changes the tempo only.
    expect(speedOf([{ acronym: 'NC', settings: { speed_change: 1.2 } }])).toEqual([1.2, 1.5]);
    expect(speedOf([{ acronym: 'DC', settings: { speed_change: 0.9 } }])).toEqual([0.9, 0.75]);
  });
});
