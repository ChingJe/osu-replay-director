/**
 * The geometry of an audio clip's strip: the volume line in dB, the time of a point on the clip and
 * back, the height of a level, and what a fade leaves.
 */
import { describe, expect, it } from 'vitest';
import type { AudioClip } from '@ord/core/edit';
import {
  dbToGain,
  fadeFactor,
  fadeLimit,
  fractionToLevel,
  levelToFraction,
  lineDbAt,
  pointLevelAt,
  pointTimeAt,
  relOfPoint,
  fileTimeAt,
  sourceRate,
} from '../src/studio/timeline/audio-model.ts';

const common = {
  id: 'x',
  start: 0,
  disabled: false,
  name: null,
  gainDb: 0,
  fadeInMs: 0,
  fadeOutMs: 0,
  volume: [],
};
const game = (extra: Partial<AudioClip> = {}) =>
  ({
    ...common,
    kind: 'gameplayAudio',
    part: 'play',
    inPoint: 4000,
    outPoint: 9000,
    ...extra,
  }) as AudioClip;
const media = {
  ...common,
  kind: 'media',
  source: { kind: 'asset' },
  inPoint: 500,
  duration: 2000,
  stream: 0,
  loop: false,
  speed: 1,
  keepPitch: true,
} as unknown as AudioClip;
const fail = {
  ...common,
  kind: 'gameplayAudio',
  part: 'fail',
  duration: 1000,
} as unknown as AudioClip;

describe('the time of a volume point', () => {
  it('goes by the source: the play’s rate for the game sound, 1 for a file, the clip’s own ms for a failure sound', () => {
    expect(sourceRate(game(), 1.5)).toBe(1.5);
    expect(sourceRate(media, 1.5)).toBe(1);
    expect(pointTimeAt(game(), 1000, 1.5)).toBe(4000 + 1500);
    expect(pointTimeAt(media, 1000, 1.5)).toBe(1500);
    expect(pointTimeAt(fail, 300, 1.5)).toBe(300);
    for (const clip of [game(), media, fail]) {
      expect(relOfPoint(clip, pointTimeAt(clip, 777, 1.5), 1.5)).toBeCloseTo(777, 9);
    }
  });

  it('is further in the file of the song, and of no other, by the song’s online offset', () => {
    const song = { ...game(), kind: 'song' } as unknown as AudioClip;
    const before = (clip: AudioClip) => pointTimeAt(clip, 1000, 1.5);
    expect(fileTimeAt(game(), 1000, 1.5, 60)).toBe(before(game()) + 90);
    expect(fileTimeAt({ ...song, speed: 'play' } as AudioClip, 1000, 1.5, -10)).toBe(
      before(game()) - 15,
    );
    const normal = { ...song, speed: 'normal' } as AudioClip;
    expect(fileTimeAt(normal, 1000, 1.5, 60)).toBe(before(normal) + 60);
    expect(fileTimeAt(media, 1000, 1.5, 60)).toBe(before(media));
  });
});

describe('the volume line', () => {
  const points = [
    { id: 'a', at: 100, db: -10 },
    { id: 'b', at: 300, db: 0 },
  ];

  it('is straight in dB between points and holds the first and last beyond them', () => {
    expect(lineDbAt(points, 0)).toBe(-10);
    expect(lineDbAt(points, 100)).toBe(-10);
    expect(lineDbAt(points, 200)).toBeCloseTo(-5, 9);
    expect(lineDbAt(points, 900)).toBe(0);
    expect(lineDbAt([], 5)).toBe(0);
  });

  it('puts a level at a height of the strip and back, holding levels beyond its range at the edges', () => {
    expect(levelToFraction(12)).toBe(0);
    expect(levelToFraction(-36)).toBe(1);
    expect(levelToFraction(100)).toBe(0);
    expect(levelToFraction(-90)).toBe(1);
    expect(fractionToLevel(levelToFraction(-12))).toBeCloseTo(-12, 9);
    expect(fractionToLevel(-1)).toBe(12);
  });

  it('gives a point the level relative to the clip’s gain, to tenths of a dB, within what a point holds', () => {
    expect(pointLevelAt(levelToFraction(-6), 0)).toBe(-6);
    expect(pointLevelAt(levelToFraction(-6), 3)).toBe(-9);
    expect(pointLevelAt(levelToFraction(-6.04), 0)).toBe(-6);
    // The strip ends at −36 dB; with a gain of +24 the point's level would be −60, the least it holds.
    expect(pointLevelAt(1, 24)).toBe(-60);
    expect(pointLevelAt(0, -60)).toBe(24);
  });

  it('turns a level into a gain, silent from the lowest level', () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6.0206)).toBeCloseTo(0.5, 4);
    expect(dbToGain(-60)).toBe(0);
  });
});

describe('the fades', () => {
  it('are linear in and out, and multiply where they meet', () => {
    expect(fadeFactor(0, 1000, 200, 200)).toBe(0);
    expect(fadeFactor(100, 1000, 200, 200)).toBeCloseTo(0.5, 9);
    expect(fadeFactor(500, 1000, 200, 200)).toBe(1);
    expect(fadeFactor(900, 1000, 200, 200)).toBeCloseTo(0.5, 9);
    expect(fadeFactor(250, 500, 500, 500)).toBeCloseTo(0.25, 9);
    expect(fadeFactor(10, 1000, 0, 0)).toBe(1);
  });

  it('are limited by what the other fade leaves of the clip', () => {
    const frame = 1000 / 60;
    expect(fadeLimit(1000, 300, frame)).toBeCloseTo(700, 6);
    expect(fadeLimit(1000, 1000, frame)).toBe(0);
    expect(fadeLimit(1000, 5000, frame)).toBe(0);
  });

  it('are never limited past the clip by rounding, and stay on the frame grid', () => {
    const frame = 1000 / 60;
    for (let i = 1; i < 400; i++) {
      const length = i * 37.31 + 0.1 * i;
      const other = (i % 7) * 13.37;
      const limit = fadeLimit(length, other, frame);
      expect(limit + other).toBeLessThanOrEqual(length);
      expect(limit).toBeGreaterThanOrEqual(0);
      expect(Math.abs(limit / frame - Math.round(limit / frame))).toBeLessThan(1e-6);
      // Not a frame short of what there is.
      if (length - other > frame) expect(limit).toBeGreaterThan(length - other - frame - 1e-6);
    }
  });
});
