import { describe, expect, it } from 'vitest';
import { MAX_SLIDER_POINTS, parseBeatmap } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import {
  autoSpeed,
  moddedSettings,
  toggleAutoMod,
  withAutoSpeed,
} from '../src/playback/auto-mods-edit.ts';
import { autoModsLabel, difficultyStats } from '../src/shell/detail/difficulty-stats.ts';

/** 4 circles and a slider; 120 BPM until 10 s, then 200 BPM for 2 s. */
const BEATMAP = parseBeatmap(
  osuFile({
    difficulty: { HPDrainRate: 5, CircleSize: 4, OverallDifficulty: 8, ApproachRate: 9 },
    timingPoints: ['0,500,4,1,0,70,1,0', '10000,300,4,1,0,70,1,0', '11000,-50,4,1,0,70,0,0'],
    hitObjects: [
      '100,100,1000,1,0,0:0:0:0:',
      '200,100,4000,1,0,0:0:0:0:',
      '300,100,8000,1,0,0:0:0:0:',
      '100,200,10500,2,0,L|300:200,1,100',
      '256,192,12000,1,0,0:0:0:0:',
    ],
  }),
  'stable',
);

describe('the detail panel’s numbers', () => {
  it('are missing for a beatmap that is too large to be played', () => {
    const points = Array.from({ length: MAX_SLIDER_POINTS / 100 + 1 }, (_, i) => `${i % 2}:1`);
    const text = osuFile({ hitObjects: [`0,0,1000,2,0,C|${points.join('|')},1`] });
    expect(difficultyStats(parseBeatmap(text, 'stable'))).toBeNull();
  });

  it('counts the objects and finds the BPM range and the main BPM', () => {
    const stats = difficultyStats(BEATMAP)!;
    expect(stats.circles).toBe(4);
    expect(stats.sliders).toBe(1);
    expect(stats.spinners).toBe(0);
    expect(stats.bpmMin).toBe(120);
    expect(stats.bpmMax).toBe(200);
    // 120 BPM lasts from 0 to 10 s, 200 BPM from 10 to 12 s.
    expect(stats.bpmMain).toBe(120);
    expect(stats.maxCombo).toBeGreaterThanOrEqual(6);
  });

  it('shows what HR and the speed mods do to the settings', () => {
    const base = { bpm: 120, lengthMs: 12_000 };
    const none = moddedSettings(BEATMAP, [], base);
    expect(none).toMatchObject({ cs: 4, hp: 5, bpm: 120, lengthMs: 12_000, rate: 1 });
    expect(none.ar).toBeCloseTo(9, 1);
    expect(none.od).toBeCloseTo(8, 5);
    const hr = moddedSettings(BEATMAP, [{ acronym: 'HR' }], base);
    expect(hr.cs).toBeCloseTo(5.2, 5);
    expect(hr.ar).toBeCloseTo(10, 1);
    const dt = moddedSettings(BEATMAP, [{ acronym: 'DT' }], base);
    expect(dt.rate).toBe(1.5);
    expect(dt.bpm).toBe(180);
    expect(dt.lengthMs).toBe(8_000);
    // AR 9 (600 ms) at 1.5× looks like 400 ms: AR 10.33.
    expect(dt.ar).toBeCloseTo(10.33, 1);
    expect(dt.od).toBeGreaterThan(none.od);
    const ht = moddedSettings(BEATMAP, [{ acronym: 'HT' }], base);
    expect(ht.ar).toBeLessThan(none.ar);
  });
});

describe('Auto’s mods', () => {
  it('turns a mod on and off, replacing the ones it conflicts with', () => {
    expect(toggleAutoMod([], 'HD')).toEqual([{ acronym: 'HD' }]);
    expect(toggleAutoMod([{ acronym: 'HD' }], 'HD')).toEqual([]);
    expect(toggleAutoMod([{ acronym: 'EZ' }], 'HR')).toEqual([{ acronym: 'HR' }]);
    expect(toggleAutoMod([{ acronym: 'HD' }, { acronym: 'DT' }], 'HT')).toEqual([
      { acronym: 'HD' },
      { acronym: 'HT' },
    ]);
    // NC takes over DT's speed; HT does not (its range is another).
    expect(toggleAutoMod([{ acronym: 'DT', settings: { speed_change: 1.3 } }], 'NC')).toEqual([
      { acronym: 'NC', settings: { speed_change: 1.3 } },
    ]);
  });

  it('sets the speed of the speed mod within its range', () => {
    expect(withAutoSpeed([{ acronym: 'HD' }, { acronym: 'DT' }], 1.25)).toEqual([
      { acronym: 'HD' },
      { acronym: 'DT', settings: { speed_change: 1.25 } },
    ]);
    expect(withAutoSpeed([{ acronym: 'DT' }], 5)).toEqual([
      { acronym: 'DT', settings: { speed_change: 2 } },
    ]);
    // The default speed is not written.
    expect(withAutoSpeed([{ acronym: 'HT' }], 0.75)).toEqual([{ acronym: 'HT' }]);
    expect(autoSpeed([{ acronym: 'HT' }])).toEqual({
      acronym: 'HT',
      speed: 0.75,
      min: 0.5,
      max: 0.99,
    });
    expect(autoSpeed([{ acronym: 'HD' }])).toBeNull();
  });

  it('names the mods on the Auto button', () => {
    expect(autoModsLabel([])).toBe('');
    expect(autoModsLabel([{ acronym: 'HD' }, { acronym: 'HR' }])).toBe('+HDHR');
    expect(
      autoModsLabel([{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.5 } }]),
    ).toBe('+HDDT 1.50×');
  });
});
