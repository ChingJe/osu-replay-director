import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERFORMANCE_PREFS,
  FFMPEG_FRAMES_IN_FLIGHT_STEPS,
  FFMPEG_THREADS_STEPS,
  STUDIO_MEMORY_STEPS_MB,
  parsePerformancePrefs,
} from '../src/prefs/performance-prefs.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs, splitPrefs } from '../src/prefs/prefs-split.ts';

describe('the performance settings', () => {
  it('start at a default that is one of the steps offered', () => {
    expect(STUDIO_MEMORY_STEPS_MB).toContain(DEFAULT_PERFORMANCE_PREFS.studioMemoryMb);
    expect(FFMPEG_FRAMES_IN_FLIGHT_STEPS).toContain(DEFAULT_PERFORMANCE_PREFS.ffmpegFramesInFlight);
    expect(FFMPEG_THREADS_STEPS).toContain(DEFAULT_PERFORMANCE_PREFS.ffmpegThreads);
    // Automatic is the default: no thread count is passed to ffmpeg.
    expect(DEFAULT_PERFORMANCE_PREFS.ffmpegThreads).toBe(0);
    expect(DEFAULT_PREFS.performance).toBe(DEFAULT_PERFORMANCE_PREFS);
  });

  it('are read back step by step, anything else taking its own default', () => {
    expect(
      parsePerformancePrefs({ studioMemoryMb: 512, ffmpegFramesInFlight: 8, ffmpegThreads: 4 }),
    ).toEqual({
      studioMemoryMb: 512,
      ffmpegFramesInFlight: 8,
      ffmpegThreads: 4,
    });
    for (const bad of [-1, 3, 1.5, 17, 32, '4', null, Number.NaN]) {
      expect(parsePerformancePrefs({ ffmpegThreads: bad }).ffmpegThreads).toBe(0);
    }
    expect(parsePerformancePrefs({ ffmpegThreads: 0 }).ffmpegThreads).toBe(0);
    expect(parsePerformancePrefs({ studioMemoryMb: 512 }).ffmpegFramesInFlight).toBe(
      DEFAULT_PERFORMANCE_PREFS.ffmpegFramesInFlight,
    );
    for (const bad of [
      undefined,
      null,
      'big',
      3,
      [],
      { studioMemoryMb: 100, ffmpegFramesInFlight: 0 },
    ]) {
      expect(parsePerformancePrefs(bad)).toEqual(DEFAULT_PERFORMANCE_PREFS);
    }
    // A number that is not one of the steps (0, a negative, a fraction, a huge one) is not taken.
    for (const value of [0, -512, 1000.5, 1e12, Number.NaN, '1024']) {
      expect(parsePerformancePrefs({ studioMemoryMb: value }).studioMemoryMb).toBe(
        DEFAULT_PERFORMANCE_PREFS.studioMemoryMb,
      );
    }
  });

  it('belong to this computer: kept in its half only, and written only when changed', () => {
    const prefs = {
      ...DEFAULT_PREFS,
      performance: { studioMemoryMb: 1024, ffmpegFramesInFlight: 6, ffmpegThreads: 2 },
    };
    const { portable, machine } = splitPrefs(prefs);
    expect(portable).not.toHaveProperty('performance');
    expect(machine.performance).toEqual({
      studioMemoryMb: 1024,
      ffmpegFramesInFlight: 6,
      ffmpegThreads: 2,
    });
    // Persisted: the machine half survives the round trip through its file.
    const stored = JSON.parse(JSON.stringify(changedHalves(prefs)));
    expect(stored.machine.performance).toEqual({
      studioMemoryMb: 1024,
      ffmpegFramesInFlight: 6,
      ffmpegThreads: 2,
    });
    expect(parsePrefs(joinPrefs(stored.portable, stored.machine)).performance).toEqual(
      prefs.performance,
    );
    // The defaults write nothing, so a default changed later reaches everyone.
    expect(changedHalves(DEFAULT_PREFS).machine).not.toHaveProperty('performance');
    const one = changedHalves({
      ...DEFAULT_PREFS,
      performance: { ...DEFAULT_PERFORMANCE_PREFS, studioMemoryMb: 2048 },
    });
    expect(one.machine.performance).toEqual({ studioMemoryMb: 2048 });
  });

  it('are not taken from a portable settings file, which cannot choose this computer’s memory', () => {
    const fromFile = parsePrefs(joinPrefs({ performance: { studioMemoryMb: 4096 } }, {}));
    expect(fromFile.performance).toEqual(DEFAULT_PERFORMANCE_PREFS);
    const withMachine = parsePrefs(
      joinPrefs(
        { performance: { studioMemoryMb: 4096 } },
        { performance: { studioMemoryMb: 512 } },
      ),
    );
    expect(withMachine.performance.studioMemoryMb).toBe(512);
  });
});
