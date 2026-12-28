/**
 * The arithmetic of the frame baselines (`frame-baseline.ts`), which every comparison of default
 * projects rests on: which frames are hashed, which differing frames are excused by a span (the
 * span's start is in, its end is out), how the mix plans are told apart, and the case file's checks.
 * No real data and no app.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareMixPlans,
  compareWindow,
  firstDifference,
  frameCountOf,
  frameWindows,
  isIdleTail,
  openedClipsProblem,
  parseExtraSpans,
  parsePlayback,
  parseShorter,
  pictureFrames,
  readCases,
  screenProblems,
  sameDuration,
  windowsContain,
  windowsWithin,
} from './frame-baseline.ts';
import type { FrameWindow, HashedWindow, Span, VideoLandmarks } from './frame-baseline.ts';

const LANDMARKS: VideoLandmarks = {
  durationMs: 60_000,
  playStartMs: 10_000,
  failure: null,
  resultsStartMs: 51_000,
  cutMs: null,
};

/** The windows as `first-end` text. */
const spans = (windows: readonly FrameWindow[]): string[] =>
  windows.map((w) => `${w.first}-${w.end}`);

describe('frameWindows', () => {
  it('hashes the head, a regular sample of the play and the tail, in order', () => {
    const windows = frameWindows(LANDMARKS, 60, 'full');
    // 3,600 frames; the head ends 3 s after the play starts (frame 780); the tail starts 3 s
    // before the results (frame 2,880); the samples are 2 s each at a quarter, half and
    // three quarters of what lies between (13 s to 48 s).
    expect(spans(windows)).toEqual(['0-780', '1245-1365', '1770-1890', '2295-2415', '2880-3600']);
    expect(windows.map((w) => w.why)).toEqual(['head', 'sample 1', 'sample 2', 'sample 3', 'tail']);
  });

  it('makes one window of windows that overlap or touch', () => {
    const windows = frameWindows(
      { ...LANDMARKS, durationMs: 20_000, playStartMs: 5000, resultsStartMs: 12_000 },
      60,
      'full',
    );
    expect(spans(windows)).toEqual(['0-1200']);
    expect(windows[0]!.why).toContain('head');
    expect(windows[0]!.why).toContain('tail');
  });

  it('puts a window around a failure, and moves the samples before it', () => {
    const windows = frameWindows(
      {
        durationMs: 100_000,
        playStartMs: 10_000,
        failure: { startMs: 60_000, endMs: 61_500 },
        resultsStartMs: 61_500,
        cutMs: null,
      },
      60,
      'full',
    );
    expect(windows.some((w) => w.why.includes('fail'))).toBe(true);
    // The failure window runs from 1 s before the fail to 3 s after the effect.
    expect(windowsContain(windows, Math.round(59 * 60))).toBe(true);
    expect(windowsContain(windows, Math.round(64.4 * 60))).toBe(true);
    // The samples lie between the head and 3 s before the failure.
    for (const w of windows.filter((w) => w.why.startsWith('sample'))) {
      expect(w.end).toBeLessThanOrEqual(57 * 60);
    }
  });

  it('adds a window around a cut, and every frame in the whole profile', () => {
    const cut = frameWindows({ ...LANDMARKS, cutMs: 30_000 }, 60, 'full');
    expect(windowsContain(cut, 30 * 60)).toBe(true);
    expect(spans(frameWindows(LANDMARKS, 60, 'whole'))).toEqual(['0-3600']);
  });

  it('has only the seconds around the start, the failure and the results when short', () => {
    expect(spans(frameWindows(LANDMARKS, 60, 'short'))).toEqual(['540-720', '3000-3180']);
  });

  it('stays inside the video', () => {
    const windows = frameWindows({ ...LANDMARKS, resultsStartMs: 59_500 }, 60, 'short');
    expect(windows.at(-1)!.end).toBe(3600);
  });
});

describe('windowsContain', () => {
  it('includes the first frame of a window and excludes its end', () => {
    const windows: FrameWindow[] = [{ why: 'a', first: 10, end: 20 }];
    expect([9, 10, 19, 20].map((frame) => windowsContain(windows, frame))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
});

/** 20 ms to a frame: frame n starts at 20n ms exactly. */
const FPS = 50;
const baseline = (first: number, hashes: string[]): HashedWindow => ({ why: 'w', first, hashes });
const allowed: Span[] = [{ startMs: 100, endMs: 200, why: 'join' }];

describe('compareWindow', () => {
  it('finds nothing when every hash is the same', () => {
    expect(compareWindow(baseline(0, ['a', 'b']), ['a', 'b'], FPS, [])).toMatchObject({
      frames: [],
      outside: [],
    });
  });

  it('lists the frames that differ, by their number in the video', () => {
    const result = compareWindow(baseline(10, ['a', 'b', 'c']), ['a', 'x', 'y'], FPS, []);
    expect(result.frames).toEqual([11, 12]);
    expect(result.outside).toEqual([11, 12]);
  });

  it('excuses a frame that starts at the first instant of a span, and not the one before', () => {
    // Frames 4, 5 start at 80 ms and 100 ms: the span [100, 200) starts at frame 5.
    const result = compareWindow(baseline(4, ['a', 'b']), ['x', 'y'], FPS, allowed);
    expect(result.frames).toEqual([4, 5]);
    expect(result.outside).toEqual([4]);
  });

  it('excuses the last frame inside a span, and not the one that starts where it ends', () => {
    // Frames 9, 10 start at 180 ms and 200 ms: the span ends at 200 ms (not included).
    const result = compareWindow(baseline(9, ['a', 'b']), ['x', 'y'], FPS, allowed);
    expect(result.outside).toEqual([10]);
  });

  it('reads a frame time a hair below the span start as inside (float rounding)', () => {
    // 60 fps: frame 1 starts at 16.666666666666668 ms; the span starts 3e-15 ms after that.
    const near: Span[] = [{ startMs: 16.666666666666671, endMs: 100, why: 'join' }];
    expect(compareWindow(baseline(1, ['a']), ['x'], 60, near).outside).toEqual([]);
    // A whole millisecond before the start is not rounding.
    const far: Span[] = [{ startMs: 17.7, endMs: 100, why: 'join' }];
    expect(compareWindow(baseline(1, ['a']), ['x'], 60, far).outside).toEqual([1]);
  });

  it('refuses a different number of frames', () => {
    expect(() => compareWindow(baseline(0, ['a', 'b']), ['a'], FPS, [])).toThrow(/1 frames/);
  });
});

describe('pictureFrames', () => {
  it('keeps the first differing frame of each span, and the first three outside', () => {
    const two: Span[] = [
      { startMs: 100, endMs: 200, why: 'one' },
      { startMs: 400, endMs: 500, why: 'two' },
    ];
    const frames = [1, 2, 3, 4, 5, 6, 7, 20, 21, 22, 23];
    expect(pictureFrames(frames, FPS, two, 20)).toEqual([1, 2, 3, 5, 20]);
    expect(pictureFrames(frames, FPS, two, 2)).toEqual([1, 2]);
  });
});

describe('firstDifference', () => {
  it('is null for the same value', () => {
    expect(firstDifference({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBeNull();
  });

  it('names the path of the first difference in nested arrays and objects', () => {
    expect(firstDifference({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe('$.a.1.b');
  });

  it('sees a missing key and a different length', () => {
    expect(firstDifference({ a: 1 }, { a: 1, b: 2 })).toBe('$.b');
    expect(firstDifference([1, 2], [1, 2, 3])).toBe('$.2');
  });

  it('tells an array from an object', () => {
    expect(firstDifference([], {})).toBe('$');
  });
});

describe('compareMixPlans', () => {
  const plan = {
    durationMs: 1000,
    music: [{ at: 0, fade: 1 }],
    sounds: [{ at: 10 }, { at: 20 }],
    media: [],
    master: { fade: 2 },
  };

  it('finds nothing in the same plan', () => {
    expect(compareMixPlans(plan, structuredClone(plan))).toEqual({ hard: null, soft: null });
  });

  it('holds the sound cues, the media cues and the length hard', () => {
    expect(compareMixPlans(plan, { ...plan, sounds: [{ at: 10 }, { at: 21 }] }).hard).toBe(
      '$.sounds.1.at',
    );
    expect(compareMixPlans(plan, { ...plan, media: [{ at: 1 }] }).hard).toBe('$.media.0');
    expect(compareMixPlans(plan, { ...plan, durationMs: 1001 }).hard).toBe('$.durationMs');
  });

  it('only reports the rest', () => {
    const changed = { ...plan, music: [{ at: 0, fade: 2 }], master: { fade: 3 } };
    expect(compareMixPlans(plan, changed)).toEqual({ hard: null, soft: '$.music.0.fade' });
  });

  it('lets the length move by float rounding only', () => {
    expect(compareMixPlans(plan, { ...plan, durationMs: 1000 + 1e-9 }).hard).toBeNull();
  });

  it('reads the new plan as the file the old one came from: -0 and NaN are what JSON makes of them', () => {
    const recorded = JSON.parse(JSON.stringify({ ...plan, music: [{ at: -0, fade: Number.NaN }] }));
    const now = { ...plan, music: [{ at: -0, fade: Number.NaN }] };
    expect(compareMixPlans(recorded, now)).toEqual({ hard: null, soft: null });
  });
});

describe('lengths of a video', () => {
  it('counts the frames whose time is before the end', () => {
    expect(frameCountOf(1000, 60)).toBe(60);
    expect(frameCountOf(1000.01, 60)).toBe(61);
    expect(frameCountOf(0, 60)).toBe(0);
  });

  it('calls two lengths the same up to float rounding', () => {
    expect(sameDuration(64_897.666666666664, 64_897.66666666667)).toBe(true);
    expect(sameDuration(1000, 1000.001)).toBe(false);
  });
});

describe('parseExtraSpans', () => {
  const text = JSON.stringify({
    '*': [{ startMs: 0, endMs: 1000, why: 'dip' }],
    one: [{ startMs: 5, endMs: 6, why: 'join' }],
    other: [{ startMs: 7, endMs: 8, why: 'not this one' }],
  });

  it('gives the spans of every case and those of the case asked for', () => {
    expect(parseExtraSpans(text, 'one').map((s) => s.why)).toEqual(['dip', 'join']);
    expect(parseExtraSpans(text, 'none').map((s) => s.why)).toEqual(['dip']);
  });

  it('refuses a span that is empty, backwards or unnamed', () => {
    for (const bad of [
      { startMs: 5, endMs: 5, why: 'x' },
      { startMs: 6, endMs: 5, why: 'x' },
      { startMs: 1, endMs: 2 },
    ]) {
      expect(() => parseExtraSpans(JSON.stringify({ '*': [bad] }), 'a')).toThrow(/needs startMs/);
    }
  });
});

describe('readCases', () => {
  it('refuses two cases with one id: they would write the same baseline files', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ord-cases-'));
    try {
      const file = path.join(dir, 'cases.json');
      const one = { id: 'a', play: { kind: 'auto' }, video: {}, windows: 'full' };
      writeFileSync(file, JSON.stringify({ version: 1, cases: [one, one] }));
      expect(() => readCases(file)).toThrow(/"a" is used twice/);
      writeFileSync(file, JSON.stringify({ version: 1, cases: [one] }));
      expect(readCases(file).cases).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('readCases and a play screen', () => {
  const read = (screen: unknown): unknown => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ord-cases-'));
    try {
      const file = path.join(dir, 'cases.json');
      const one = { id: 'a', play: { kind: 'auto' }, video: {}, windows: 'full', screen };
      writeFileSync(file, JSON.stringify({ version: 1, cases: [one] }));
      return readCases(file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('refuses a second skin with no cut, and a play screen with no moment', () => {
    expect(() => read({ secondSkin: 'builtin:flat', at: [1000] })).toThrow(
      /second skin and no cut/,
    );
    expect(() => read({ cutAtMs: 5000, at: [] })).toThrow(/no moment to pause at/);
    expect(() => read({ cutAtMs: 5000, secondSkin: 'builtin:flat', at: [1000] })).not.toThrow();
  });
});

describe('the playback settings a run stores before each case', () => {
  it('are none when not given, and the settings given as values the app keeps', () => {
    expect(parsePlayback(undefined)).toBeNull();
    expect(parsePlayback('{}')).toEqual({});
    expect(parsePlayback('{"beatmapVideo":false,"ignoreBeatmapSkin":true}')).toEqual({
      beatmapVideo: false,
      ignoreBeatmapSkin: true,
    });
    expect(parsePlayback('{"backgroundDim":50,"cursorSize":1.5,"audioOffsetMs":-20}')).toEqual({
      backgroundDim: 50,
      cursorSize: 1.5,
      audioOffsetMs: -20,
    });
  });

  it('refuses what is not such an object, saying which settings there are', () => {
    for (const bad of [
      '',
      '{beatmapVideo:false}',
      '[]',
      'null',
      'false',
      '{"beatmapVideo":"no"}',
      '{"beatmapVideo":0}',
      '{"beatmapvideo":false}',
      '{"backgroundDim":"50"}',
      '{"backgroundDim":true}',
      '{"backgroundDim":500}',
      '{"cursorSize":0}',
    ]) {
      expect(() => parsePlayback(bad), bad).toThrow(
        /^ORD_FRAME_PLAYBACK wants a JSON object of playback settings, true or false for .*beatmapVideo.* and a number .* for .*backgroundDim/,
      );
    }
  });
});

describe('a video that lost its idle tail', () => {
  it('names the frames per case and refuses anything that is not a count', () => {
    expect(parseShorter(undefined).size).toBe(0);
    expect([...parseShorter('a:60, b:3')]).toEqual([
      ['a', 60],
      ['b', 3],
    ]);
    for (const bad of ['a', 'a:0', 'a:-1', 'a:x', ':5', 'a:1.5']) {
      expect(() => parseShorter(bad), bad).toThrow(/ORD_FRAME_SHORTER/);
    }
  });

  it('is idle only when the lost frames are one picture', () => {
    const hashes = ['a', 'b', 'c', 'z', 'z', 'z'];
    expect(isIdleTail(hashes, 3)).toBe(true);
    expect(isIdleTail(hashes, 2)).toBe(true);
    expect(isIdleTail(hashes, 4)).toBe(false);
    // Nothing lost, or every frame lost, is not an idle tail.
    expect(isIdleTail(hashes, 0)).toBe(false);
    expect(isIdleTail(hashes, 6)).toBe(false);
  });

  it('cuts the recorded windows to the frames that are left', () => {
    const windows: HashedWindow[] = [
      { why: 'head', first: 0, hashes: ['a', 'b', 'c'] },
      { why: 'tail', first: 5, hashes: ['d', 'e', 'f', 'g'] },
    ];
    expect(windowsWithin(windows, 100)).toEqual(windows);
    expect(windowsWithin(windows, 7)).toEqual([
      windows[0],
      { why: 'tail', first: 5, hashes: ['d', 'e'] },
    ]);
    expect(windowsWithin(windows, 4)).toEqual([windows[0]]);
    expect(windowsWithin(windows, 5)).toEqual([windows[0]]);
  });

  it('lets the mix plan be shorter by exactly the length asked for', () => {
    const plan = { durationMs: 1000, sounds: [{ at: 1 }], media: [] };
    expect(compareMixPlans(plan, { ...plan, durationMs: 900 }).hard).toBe('$.durationMs');
    expect(compareMixPlans(plan, { ...plan, durationMs: 900 }, 100).hard).toBeNull();
    expect(compareMixPlans(plan, { ...plan, durationMs: 900 }, 50).hard).toBe('$.durationMs');
    expect(compareMixPlans(plan, { ...plan, durationMs: 1000 }, 100).hard).toBe('$.durationMs');
    expect(compareMixPlans(plan, { ...plan, durationMs: 1100 }, 100).hard).toBe('$.durationMs');
    expect(compareMixPlans(plan, { ...plan, sounds: [{ at: 2 }], durationMs: 900 }, 100).hard).toBe(
      '$.sounds.0.at',
    );
  });
});

describe('openedClipsProblem', () => {
  const given = ['a:element', 'b:element', 'c:scene'];

  it('accepts the same clips in any order', () => {
    expect(openedClipsProblem(given, ['c:scene', 'a:element', 'b:element'])).toBeNull();
  });

  it('names a missing clip and an unexpected one', () => {
    expect(openedClipsProblem(given, ['a:element', 'b:element', 'x:element'])).toBe(
      'its clips are not there (missing: c:scene; unexpected: x:element)',
    );
  });

  it('tells a clip of the same id and another kind from the clip', () => {
    expect(openedClipsProblem(given, ['a:element', 'b:element', 'c:fail'])).toContain(
      'missing: c:scene',
    );
  });
});

describe('screenProblems', () => {
  const shots = [
    { why: 'at 1000', hash: 'a' },
    { why: 'at 2000', hash: 'b' },
  ];

  it('finds nothing in pictures that are the same', () => {
    expect(screenProblems(shots, [...shots].reverse())).toEqual([]);
  });

  it('names a picture that differs, one that was not drawn and one that is new', () => {
    expect(
      screenProblems(shots, [
        { why: 'at 1000', hash: 'x' },
        { why: 'at 3000', hash: 'c' },
      ]),
    ).toEqual(['at 1000: the picture differs', 'at 2000: not drawn', 'at 3000: not recorded']);
  });

  it('refuses a baseline that has no pictures at all', () => {
    expect(screenProblems(undefined, shots)).toEqual(['the baseline has no play screen pictures']);
  });
});
