/**
 * What the scenes take of a play (`playSceneInput`): the beatmap's own settings, tempo and length
 * stay what the file says whatever the play's mods do to the values the play is judged by, and a
 * play is Auto's when it has no replay file, whatever its player is called.
 */
import { describe, expect, it } from 'vitest';
import { createRules, parseBeatmap, processBeatmap } from '@ord/core';
import type { AppliedMod, Game, Replay } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { playSceneInput } from '../src/export/scene-play.ts';
import type { ExportPlay } from '../src/export/export-play.ts';

/** HP 5, CS 3, OD 7, AR 8; 150 BPM; the objects span 1 s to 61 s. */
const PARSED = parseBeatmap(
  osuFile({
    difficulty: {
      HPDrainRate: 5,
      CircleSize: 3,
      OverallDifficulty: 7,
      ApproachRate: 8,
      SliderMultiplier: 1.4,
      SliderTickRate: 1,
    },
    timingPoints: ['0,400,4,1,0,100,1,0'],
    hitObjects: ['100,100,1000,1,0', '200,200,61000,1,0'],
  }),
  'stable',
);

const GAME = {
  score: 123_456,
  accuracy: 0.97,
  maxCombo: 2,
  counts: { count300: 2, count100: 0, count50: 0, countMiss: 0 },
  grade: 'S',
} as unknown as Game;

function playOf(mods: readonly AppliedMod[], replay: Replay | null): ExportPlay['play'] {
  const rules = createRules({ client: 'stable', mods });
  return {
    data: {
      parsed: PARSED,
      beatmap: processBeatmap(PARSED, { mods: rules.mods }),
      backgroundUrl: null,
    },
    rules,
    replay,
  } as unknown as ExportPlay['play'];
}

function input(mods: readonly AppliedMod[], replay: Replay | null, utcOffset?: number | null) {
  return playSceneInput({ play: playOf(mods, replay), result: GAME }, utcOffset);
}

const REPLAY = { timestamp: 1_700_000_000_000 } as Replay;

describe('the beatmap’s own settings in a play’s scene data', () => {
  it('are the file’s whatever the play’s mods change', () => {
    for (const mods of [[], [{ acronym: 'DT' }], [{ acronym: 'HT' }], [{ acronym: 'HR' }]]) {
      const { beatmap } = input(mods, REPLAY);
      expect(beatmap.base, JSON.stringify(mods)).toEqual({
        cs: 3,
        ar: 8,
        od: 7,
        hp: 5,
        bpm: { main: 150, min: 150, max: 150 },
        lengthMs: 60_000,
      });
    }
    const adjusted = input(
      [{ acronym: 'DA', settings: { circle_size: 6, approach_rate: 10, overall_difficulty: 2 } }],
      REPLAY,
    );
    expect(adjusted.beatmap.base).toMatchObject({ cs: 3, ar: 8, od: 7, hp: 5 });
    expect(adjusted.beatmap.cs).toBe(6);
  });

  it('differ from the values under the mods, which a speed or difficulty mod changes', () => {
    const hardRock = input([{ acronym: 'HR' }], REPLAY).beatmap;
    expect(hardRock.base.ar).toBe(8);
    expect(hardRock.ar).toBeCloseTo(10, 9);
    expect(hardRock.base.cs).toBe(3);
    expect(hardRock.cs).toBeCloseTo(3 * 1.3, 5);
    const easy = input([{ acronym: 'EZ' }], REPLAY).beatmap;
    expect(easy.base.od).toBe(7);
    expect(easy.od).toBeCloseTo(3.5, 5);
    const doubleTime = input([{ acronym: 'DT' }], REPLAY).beatmap;
    // Speed mods leave the settings alone and change the tempo and length that are heard.
    expect(doubleTime.base.bpm.main).toBe(150);
    expect(doubleTime.bpm.main).toBeCloseTo(225, 9);
    expect(doubleTime.base.lengthMs).toBe(60_000);
    expect(doubleTime.lengthMs).toBeCloseTo(40_000, 9);
    const halfTime = input([{ acronym: 'HT' }], REPLAY).beatmap;
    expect(halfTime.bpm.main).toBeCloseTo(112.5, 9);
    expect(halfTime.lengthMs).toBeCloseTo(80_000, 9);
  });
});

describe('whether a play is Auto’s', () => {
  it('follows the replay: none is Auto, a file is a player, whatever the name', () => {
    expect(input([], null).play.auto).toBe(true);
    expect(input([], REPLAY).play.auto).toBe(false);
    expect(input([], { ...REPLAY, playerName: 'Auto' } as Replay).play.auto).toBe(false);
  });
});

describe('the unstable rate of a play', () => {
  const rated = (unstableRates: number[]) =>
    playSceneInput({
      play: playOf([], REPLAY),
      result: GAME,
      record: {
        hits: unstableRates.map((_, at) => ({ time: 1000 * at, offset: 0, result: 'great' })),
        unstableRates,
      } as unknown as ExportPlay['record'],
    }).play.unstableRate;

  it('is that of every hit, and none without one or without the record', () => {
    expect(rated([10, 84.2])).toBe(84.2);
    expect(rated([])).toBeNull();
    expect(input([], REPLAY).play.unstableRate).toBeNull();
  });
});

describe('the zone of a play’s date in its scene data', () => {
  it('is the job’s, and local time when there is none', () => {
    expect(input([], REPLAY, 540).utcOffset).toBe(540);
    expect(input([], REPLAY, -300).utcOffset).toBe(-300);
    expect(input([], REPLAY).utcOffset).toBeNull();
  });
});
