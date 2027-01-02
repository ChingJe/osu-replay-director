import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERFORMANCE_PREFS,
  FFMPEG_THREADS_STEPS,
  LIBRARY_PICTURE_STEPS_MB,
  PREVIEW_RATE_CHOICES,
  STUDIO_MEMORY_STEPS_MB,
  parsePerformancePrefs,
} from '../src/prefs/performance-prefs.ts';
import { DEFAULT_LIBRARY_PICTURE_MB } from '../src/library/library-pictures.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs, splitPrefs } from '../src/prefs/prefs-split.ts';

describe('the performance settings', () => {
  it('start at a default that is one of the steps offered', () => {
    expect(STUDIO_MEMORY_STEPS_MB).toContain(DEFAULT_PERFORMANCE_PREFS.studioMemoryMb);
    expect(FFMPEG_THREADS_STEPS).toContain(DEFAULT_PERFORMANCE_PREFS.ffmpegThreads);
    expect(LIBRARY_PICTURE_STEPS_MB).toEqual([32, 64, 128, 256, 512]);
    expect(DEFAULT_PERFORMANCE_PREFS.libraryPictureCacheMb).toBe(DEFAULT_LIBRARY_PICTURE_MB);
    // Automatic is the default: no thread count is passed to ffmpeg.
    expect(DEFAULT_PERFORMANCE_PREFS.ffmpegThreads).toBe(0);
    expect(DEFAULT_PREFS.performance).toBe(DEFAULT_PERFORMANCE_PREFS);
  });

  it('read a file saved before the library picture cache existed, giving it the default', () => {
    // What an older version stored: no libraryPictureCacheMb at all.
    const old = { studioMemoryMb: 768, ffmpegThreads: 4, previewRate: 30 };
    expect(parsePerformancePrefs(old)).toEqual({ ...old, libraryPictureCacheMb: 128 });
    expect(parsePrefs({ performance: old }).performance.libraryPictureCacheMb).toBe(128);
    expect(parsePerformancePrefs({ libraryPictureCacheMb: 512 }).libraryPictureCacheMb).toBe(512);
    for (const bad of [0, 100, -32, '64', null, Number.NaN, 1e12]) {
      expect(parsePerformancePrefs({ libraryPictureCacheMb: bad }).libraryPictureCacheMb).toBe(128);
    }
  });

  it('read a file of a released version that holds frames in flight to ffmpeg, and drop it', () => {
    // Released versions offered the number in Settings → Performance; it is now always 3.
    const released = { studioMemoryMb: 768, ffmpegFramesInFlight: 8, ffmpegThreads: 4 };
    const read = parsePrefs(joinPrefs(null, { performance: released }));
    expect(read.performance).toEqual({
      ...DEFAULT_PERFORMANCE_PREFS,
      studioMemoryMb: 768,
      ffmpegThreads: 4,
    });
    expect(read.performance).not.toHaveProperty('ffmpegFramesInFlight');
    // What is written back has it no more.
    expect(changedHalves(read).machine.performance).toEqual({
      studioMemoryMb: 768,
      ffmpegThreads: 4,
    });
    expect(parsePerformancePrefs({ ffmpegFramesInFlight: 16 })).toEqual(DEFAULT_PERFORMANCE_PREFS);
  });

  it('are read back step by step, anything else taking its own default', () => {
    expect(
      parsePerformancePrefs({
        studioMemoryMb: 512,
        libraryPictureCacheMb: 64,
        ffmpegThreads: 4,
        previewRate: 'display',
      }),
    ).toEqual({
      studioMemoryMb: 512,
      libraryPictureCacheMb: 64,
      ffmpegThreads: 4,
      previewRate: 'display',
    });
    for (const bad of [-1, 3, 1.5, 17, 32, '4', null, Number.NaN]) {
      expect(parsePerformancePrefs({ ffmpegThreads: bad }).ffmpegThreads).toBe(0);
    }
    expect(parsePerformancePrefs({ ffmpegThreads: 0 }).ffmpegThreads).toBe(0);
    expect(parsePerformancePrefs({ studioMemoryMb: 512 }).ffmpegThreads).toBe(
      DEFAULT_PERFORMANCE_PREFS.ffmpegThreads,
    );
    for (const bad of [undefined, null, 'big', 3, [], { studioMemoryMb: 100, ffmpegThreads: 3 }]) {
      expect(parsePerformancePrefs(bad)).toEqual(DEFAULT_PERFORMANCE_PREFS);
    }
    // A number that is not one of the steps (0, a negative, a fraction, a huge one) is not taken.
    for (const value of [0, -512, 1000.5, 1e12, Number.NaN, '1024']) {
      expect(parsePerformancePrefs({ studioMemoryMb: value }).studioMemoryMb).toBe(
        DEFAULT_PERFORMANCE_PREFS.studioMemoryMb,
      );
    }
  });

  it('read the preview frame rate: any of the choices, 60 for a file from before it existed', () => {
    for (const choice of PREVIEW_RATE_CHOICES) {
      expect(parsePerformancePrefs({ previewRate: choice }).previewRate).toBe(choice);
    }
    // Settings written before the choice existed (v0.1.0 to v0.2.x) have no such field.
    expect(parsePerformancePrefs({ studioMemoryMb: 2048, ffmpegThreads: 0 }).previewRate).toBe(60);
    expect(parsePrefs({}).performance.previewRate).toBe(60);
    expect(parsePrefs({ performance: { studioMemoryMb: 512 } }).performance.previewRate).toBe(60);
    for (const bad of [0, 24, 120, '60', '30', 'Display', 'match', null, true, [], Number.NaN]) {
      expect(parsePerformancePrefs({ previewRate: bad }).previewRate).toBe(60);
    }
    expect(DEFAULT_PERFORMANCE_PREFS.previewRate).toBe(60);
    expect(PREVIEW_RATE_CHOICES).toContain(DEFAULT_PERFORMANCE_PREFS.previewRate);
  });

  it('belong to this computer: kept in its half only, and written only when changed', () => {
    const prefs = {
      ...DEFAULT_PREFS,
      performance: {
        studioMemoryMb: 1024,
        libraryPictureCacheMb: 256,
        ffmpegThreads: 2,
        previewRate: 'display' as const,
      },
    };
    const { portable, machine } = splitPrefs(prefs);
    expect(portable).not.toHaveProperty('performance');
    expect(machine.performance).toEqual({
      studioMemoryMb: 1024,
      libraryPictureCacheMb: 256,
      ffmpegThreads: 2,
      previewRate: 'display',
    });
    // Persisted: the machine half survives the round trip through its file.
    const stored = JSON.parse(JSON.stringify(changedHalves(prefs)));
    expect(stored.machine.performance).toEqual({
      studioMemoryMb: 1024,
      libraryPictureCacheMb: 256,
      ffmpegThreads: 2,
      previewRate: 'display',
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
    const fromFile = parsePrefs(
      joinPrefs({ performance: { studioMemoryMb: 4096, previewRate: 'display' } }, {}),
    );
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
