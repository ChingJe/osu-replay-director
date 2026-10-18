import { beforeAll, describe, expect, it } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { playInputs } from '../src/game/playback.ts';
import { createGame } from '../src/game/game.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import {
  DOUBLE_TIME_RATE,
  DT_RATE_MAX,
  DT_RATE_MIN,
  modClockRate,
  modScoreMultiplier,
  normalizeDtRate,
} from '../src/rules/mods.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { readZipTextEntries } from './zip-reader.ts';
import { makeMap } from './game-helpers.ts';

// The adjustable DT rate.

describe('DT rate', () => {
  it('has the range of osu!lazer', () => {
    expect([DT_RATE_MIN, DT_RATE_MAX, DOUBLE_TIME_RATE]).toEqual([1.01, 2, 1.5]);
  });

  it.each([
    [1.5, 1.5],
    [1.01, 1.01],
    [2, 2],
    [1.23, 1.23],
    [1.234, 1.23],
    [1.236, 1.24],
    [1.006, 1.01],
    [1.0, 1.01],
    [0.5, 1.01],
    [-3, 1.01],
    [1.999, 2],
    [2.5, 2],
    [100, 2],
  ])('normalizes %d to %d', (value, expected) => {
    expect(normalizeDtRate(value)).toBe(expected);
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    '1.7',
    null,
    undefined,
    {},
  ])('gives 1.5 for %s', (value) => {
    expect(normalizeDtRate(value)).toBe(1.5);
  });

  it('is a multiple of the step', () => {
    for (let n = 101; n <= 200; n++) {
      expect(normalizeDtRate(n / 100)).toBe(n / 100);
      expect(normalizeDtRate(n / 100 + 0.004)).toBe(n / 100);
    }
  });

  it('sets the clock rate with DT only', () => {
    expect(modClockRate(['DT'])).toBe(1.5);
    expect(modClockRate(['DT'], 1.01)).toBe(1.01);
    expect(modClockRate(['NF', 'DT'], 2)).toBe(2);
    expect(modClockRate(['DT'], 3)).toBe(2);
    expect(modClockRate(['DT'], Number.NaN)).toBe(1.5);
    expect(modClockRate([], 2)).toBe(1);
    expect(modClockRate(['HD'], 1.2)).toBe(1);
  });

  it('reaches the game, and the score multiplier stays 1.12', () => {
    const beatmap = makeMap({ hitObjects: ['256,192,1000,1,0'] });
    for (const dtRate of [1.01, 1.5, 2.0]) {
      const game = createGame(beatmap, { mods: ['DT'], dtRate });
      expect(game.clockRate).toBe(dtRate);
      expect(game.modMultiplier).toBe(modScoreMultiplier(['DT']));
      expect(game.modMultiplier).toBe(1.12);
      expect(createGame(beatmap, { dtRate }).clockRate).toBe(1);
    }
    expect(createGame(beatmap, { mods: ['DT'] }).clockRate).toBe(1.5);
    expect(createGame(beatmap, { mods: ['DT'], dtRate: 7 }).clockRate).toBe(2);
    expect(createGame(beatmap, { mods: ['DT'], dtRate: Number.NaN }).clockRate).toBe(1.5);
  });
});

const DIFFICULTIES: [string, number][] = [
  ['Normal', 656],
  ["MapperA's Hard", 985],
  ["MapperB's Insane", 1242],
  ["MapperD's Special", 1658],
  ["MapperC's DiffC", 1714],
  ['DiffD', 1925],
];

describeWithLocalData(
  'Auto with the DT rate on local real map (local data)',
  [LOCAL_FILES.realMapOsz],
  () => {
    const byVersion = new Map<string, ProcessedBeatmap>();
    beforeAll(async () => {
      const files = await readZipTextEntries(localPath(LOCAL_FILES.realMapOsz), (name) =>
        name.endsWith('.osu'),
      );
      for (const text of files.values()) {
        const parsed = parseBeatmap(text);
        byVersion.set(parsed.metadata.version, processBeatmap(parsed));
      }
    });

    it.each(DIFFICULTIES)('%s: perfect at 1.01 and 2.0', (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      for (const dtRate of [1.01, 2.0]) {
        const game = createGame(beatmap, { mods: ['DT'], dtRate });
        playInputs(
          game,
          generateAutoInputs(beatmap, { mods: ['DT'], dtRate, cursor: { style: 'natural' } }),
        );
        expect(game.clockRate).toBe(dtRate);
        expect(game.counts.count300).toBe(beatmap.hitObjects.length);
        expect(game.maxCombo).toBe(maxCombo);
        expect(game.grade).toBe('SS');
      }
    });
  },
);
