import { describe, expect, it } from 'vitest';
import { DOUBLE_TIME_RATE, clockRate, hasSilverGrades } from '../src/mods.ts';
import { resultForTimingError } from '../src/rules/stable/judgement.ts';
import { sliderResult } from '../src/rules/slider-result.ts';
import { roundHalfToEven } from '../src/math.ts';
import {
  accuracy,
  computeGrade,
  difficultyMultiplier,
  hitScore,
  modScoreMultiplier,
  scoringDrainSeconds,
} from '../src/rules/stable/scoring.ts';
import type { HitObject, Slider } from '../src/objects/types.ts';
import type { HitCounts } from '../src/rules/results.ts';
import type { Judgement, ScoreChange } from '../src/rules/types.ts';
import { click, judgements, makeGame, stableScoring } from './game-helpers.ts';
import { applied } from './mods.ts';

/** Acronyms of the mods whose ScoreV1 multiplier is tested. */
type Mod = 'NF' | 'HD' | 'DT' | 'SO';

function counts(count300: number, count100 = 0, count50 = 0, countMiss = 0): HitCounts {
  return { count300, count100, count50, countMiss };
}

describe('mods', () => {
  it.each<[Mod[], number]>([
    [[], 1],
    [['NF'], 0.5],
    [['HD'], 1.06],
    [['DT'], 1.12],
    [['HD', 'DT'], 1.06 * 1.12],
    [['NF', 'HD'], 0.53],
    [['NF', 'DT'], 0.56],
    [['NF', 'HD', 'DT'], 0.5 * 1.06 * 1.12],
    [['SO'], 0.9],
    [['HD', 'SO'], 1.06 * 0.9],
  ])('%j multiplies the score by %d', (mods, multiplier) => {
    expect(modScoreMultiplier(applied(...mods))).toBeCloseTo(multiplier, 12);
    expect(
      stableScoring(makeGame({ hitObjects: ['1,1,1000,1,0'] }, { mods: applied(...mods) }))
        .modMultiplier,
    ).toBeCloseTo(multiplier, 12);
  });

  it('counts a repeated mod once and orders them', () => {
    expect(modScoreMultiplier(applied('DT', 'DT'))).toBe(1.12);
    expect(makeGame({ hitObjects: [] }, { mods: applied('DT', 'HD', 'DT') }).mods).toEqual(
      applied('HD', 'DT'),
    );
  });

  it('only DT changes the clock rate', () => {
    expect(DOUBLE_TIME_RATE).toBe(1.5);
    expect(clockRate([])).toBe(1);
    expect(clockRate(applied('NF', 'HD'))).toBe(1);
    expect(clockRate(applied('HD', 'DT'))).toBe(1.5);
    expect(makeGame({ hitObjects: [] }, { mods: applied('DT') }).clockRate).toBe(1.5);
  });
});

describe('ScoreV1', () => {
  it('computes the difficulty multiplier', () => {
    const base = { hpDrainRate: 6, circleSize: 4, overallDifficulty: 8 };
    // 100 objects in 50 s: density 16. (6 + 4 + 8 + 16) / 38 * 5 = 4.47.
    expect(difficultyMultiplier({ ...base, objectCount: 100, drainSeconds: 50 })).toBe(4);
    // 100 objects in 100 s: density 8. 26 / 38 * 5 = 3.42.
    expect(difficultyMultiplier({ ...base, objectCount: 100, drainSeconds: 100 })).toBe(3);
    // Density is capped at 16: 1000 objects in 10 s.
    expect(difficultyMultiplier({ ...base, objectCount: 1000, drainSeconds: 10 })).toBe(4);
    // HP 10, CS 7, OD 10 and full density: 43 / 38 * 5 = 5.66.
    expect(
      difficultyMultiplier({
        hpDrainRate: 10,
        circleSize: 7,
        overallDifficulty: 10,
        objectCount: 100,
        drainSeconds: 10,
      }),
    ).toBe(6);
    // 20 objects in 80 s: density 2. (2 + 2 + 2 + 2) / 38 * 5 = 1.05.
    expect(
      difficultyMultiplier({
        hpDrainRate: 2,
        circleSize: 2,
        overallDifficulty: 2,
        objectCount: 20,
        drainSeconds: 80,
      }),
    ).toBe(1);
    // Halves round to even: (5 + 4 + 4 + 6) / 38 * 5 = 2.5 -> 2.
    expect(
      difficultyMultiplier({
        hpDrainRate: 5,
        circleSize: 4,
        overallDifficulty: 4,
        objectCount: 75,
        drainSeconds: 100,
      }),
    ).toBe(2);
    // No play time: maximum density, with or without objects (as lazer).
    expect(difficultyMultiplier({ ...base, objectCount: 1, drainSeconds: 0 })).toBe(4);
    expect(difficultyMultiplier({ ...base, objectCount: 0, drainSeconds: 0 })).toBe(4);
    // Breaks longer than the map: negative time clamps the density to 0. 18 / 38 * 5 = 2.37.
    expect(difficultyMultiplier({ ...base, objectCount: 10, drainSeconds: -5 })).toBe(2);
    // Settings are taken in single precision: OD 9.2 is 9.199999809...
    expect(
      difficultyMultiplier({
        hpDrainRate: 6,
        circleSize: 4,
        overallDifficulty: 9.2,
        objectCount: 1000,
        drainSeconds: 100,
      }),
    ).toBe(5); // 35.2 / 38 * 5 = 4.63
  });

  it('rounds halves to the even integer', () => {
    expect(roundHalfToEven(0.5)).toBe(0);
    expect(roundHalfToEven(1.5)).toBe(2);
    expect(roundHalfToEven(2.5)).toBe(2);
    expect(roundHalfToEven(3.5)).toBe(4);
    expect(roundHalfToEven(2.4)).toBe(2);
    expect(roundHalfToEven(2.6)).toBe(3);
    expect(roundHalfToEven(-1.5)).toBe(-2);
    expect(roundHalfToEven(-2.5)).toBe(-2);
    expect(roundHalfToEven(7)).toBe(7);
  });

  it('measures play time in whole seconds from the first to the last object without breaks', () => {
    const objects = [{ time: 1000 }, { time: 5000 }, { time: 61_000 }];
    expect(scoringDrainSeconds(objects, [])).toBe(60);
    expect(scoringDrainSeconds(objects, [{ startTime: 10_000, endTime: 30_000 }])).toBe(40);
    // Truncated, not rounded.
    expect(scoringDrainSeconds([{ time: 1000 }, { time: 61_999 }], [])).toBe(60);
    expect(scoringDrainSeconds([{ time: 1000 }, { time: 1999 }], [])).toBe(0);
    // Times are rounded to whole milliseconds first.
    expect(scoringDrainSeconds([{ time: 0.4 }, { time: 999.6 }], [])).toBe(1);
    expect(scoringDrainSeconds([], [])).toBe(0);
    expect(scoringDrainSeconds([{ time: 5 }], [])).toBe(0);
  });

  it('uses the multiplier of the beatmap in the game', () => {
    // 41 circles over 20 s, 5 s of them a break: 41 / 15 * 8 = 21.9 -> 16; -> 4.
    const dense = makeGame({
      events: ['2,6000,11000'],
      hitObjects: Array.from({ length: 41 }, (_, i) => `100,100,${1000 + i * 500},1,0`),
    });
    expect(stableScoring(dense).difficultyMultiplier).toBe(4);
    // 3 circles over 20 s: 1.2. (6 + 4 + 8 + 1.2) / 38 * 5 = 2.53 -> 3.
    const sparse = makeGame({
      hitObjects: ['100,100,1000,1,0', '100,100,11000,1,0', '100,100,21000,1,0'],
    });
    expect(stableScoring(sparse).difficultyMultiplier).toBe(3);
    // The same with a 15 s break: 3 / 5 * 8 = 4.8. 22.8 / 38 * 5 = 3.
    // HP 2: (2 + 4 + 8 + 1.2) / 38 * 5 = 2.0.
    const easy = makeGame({
      hp: 2,
      hitObjects: ['100,100,1000,1,0', '100,100,11000,1,0', '100,100,21000,1,0'],
    });
    expect(stableScoring(easy).difficultyMultiplier).toBe(2);
  });

  it('computes the points of a hit by hand-checked examples', () => {
    // No bonus for the first two hits of a combo.
    expect(hitScore(300, 0, 4, 1)).toBe(300);
    expect(hitScore(300, 1, 4, 1)).toBe(300);
    // 300 + 300 * 1 * 4 / 25 = 348.
    expect(hitScore(300, 2, 4, 1)).toBe(348);
    // 300 + 300 * 99 * 4 / 25 = 5052.
    expect(hitScore(300, 100, 4, 1)).toBe(5052);
    // 100 + 100 * 10 * 4 * 1.06 / 25 = 269.6, truncated.
    expect(hitScore(100, 11, 4, 1.06)).toBe(269);
    // 50 + 50 * 2 * 5 * 0.5 / 25 = 60.
    expect(hitScore(50, 3, 5, 0.5)).toBe(60);
    // 300 + 300 * 49 * 3 * 1.12 / 25 = 300 + 1975.68.
    expect(hitScore(300, 50, 3, 1.12)).toBe(2275);
    expect(hitScore(0, 50, 3, 1.12)).toBe(0);
  });

  // Five circles 500 ms apart: 5 / 2 * 8 = 20 -> 16, multiplier 4.
  const FIVE = {
    hitObjects: [0, 1, 2, 3, 4].map((i) => `${100 + i * 50},100,${1000 + i * 500},1,0`),
  };

  function playFive(mods: Mod[], errors: (number | null)[]) {
    const game = makeGame(FIVE, { mods: applied(...mods) });
    const gained: number[] = [];
    errors.forEach((error, i) => {
      if (error === null) return;
      const events = click(game, 1000 + i * 500 + error, 100 + i * 50, 100);
      gained.push(...judgements(events).map((event) => event.scoreGained));
    });
    game.advance(10_000);
    return { game, gained };
  }

  it('adds up a full combo', () => {
    const { game, gained } = playFive([], [0, 0, 0, 0, 0]);
    expect(stableScoring(game).difficultyMultiplier).toBe(4);
    // Combo before each hit: 0, 1, 2, 3, 4.
    expect(gained).toEqual([300, 300, 348, 396, 444]);
    expect(game.score).toBe(1788);
    expect(game.combo).toBe(5);
    expect(game.maxCombo).toBe(5);
    expect(game.accuracy).toBe(1);
    expect(game.grade).toBe('SS');
  });

  it('applies mod multipliers to the combo part', () => {
    // 300 * k * 4 * 1.12 / 25 = 53.76 k -> 53, 107, 161.
    expect(playFive(['DT'], [0, 0, 0, 0, 0]).gained).toEqual([300, 300, 353, 407, 461]);
    // x 1.06: 50.88 k -> 50, 101, 152.
    expect(playFive(['HD'], [0, 0, 0, 0, 0]).gained).toEqual([300, 300, 350, 401, 452]);
    // x 0.5: 24 k.
    expect(playFive(['NF'], [0, 0, 0, 0, 0]).gained).toEqual([300, 300, 324, 348, 372]);
    // x 1.06 x 1.12 = 1.1872: 56.9856 k -> 56, 113, 170.
    const both = playFive(['HD', 'DT'], [0, 0, 0, 0, 0]);
    expect(both.gained).toEqual([300, 300, 356, 413, 470]);
    expect(both.game.grade).toBe('SSH');
  });

  it('mixes results, resets the combo on a miss and keeps the best combo', () => {
    // 300, 100 (40 ms late), 50 (80 ms late), miss, 300.
    const { game, gained } = playFive(['NF'], [0, 40, 80, null, 0]);
    // NF: 100 at combo 1 -> 100; 50 at combo 2 -> 50 + 2 * 4 * 0.5 = 54;
    // the miss gives 0, and after it the last 300 is at combo 0.
    expect(gained).toEqual([300, 100, 54, 0, 300]);
    expect(game.score).toBe(754);
    expect(game.counts).toEqual({ count300: 2, count100: 1, count50: 1, countMiss: 1 });
    expect(game.combo).toBe(1);
    expect(game.maxCombo).toBe(3);
    // (600 + 100 + 50) / 1500.
    expect(game.accuracy).toBe(0.5);
    expect(game.grade).toBe('D');
  });
});

describe('results that do not affect the combo', () => {
  // A circle and a slider with a tick.
  const MAP = { hitObjects: ['100,100,1000,1,0', '100,100,2000,2,0,L|380:100,1,280'] };

  it('neither add to it nor break it, ignored ones scoring nothing', () => {
    const game = makeGame(MAP);
    const processor = stableScoring(game);
    const [circle, slider] = game.beatmap.hitObjects as [HitObject, Slider];
    const tick = slider.events.find((event) => event.kind === 'tick')!;
    for (let i = 0; i < 5; i++) processor.apply({ type: 'object', object: circle, result: 300 });
    const combo = processor.combo;
    const score = processor.score;
    const judged = (judgement: Judgement): ScoreChange => processor.apply(judgement);

    for (const result of ['ignoreHit', 'ignoreMiss'] as const) {
      expect(judged({ type: 'object', object: slider, result })).toEqual({
        scoreGained: 0,
        comboLost: 0,
      });
      expect(judged({ type: 'sliderPoint', slider, point: tick, result })).toEqual({
        scoreGained: 0,
        comboLost: 0,
      });
    }
    expect(judged({ type: 'sliderPoint', slider, point: tick, result: 'smallTickMiss' })).toEqual({
      scoreGained: 0,
      comboLost: 0,
    });
    expect(
      judged({ type: 'sliderPoint', slider, point: tick, result: 'smallTickHit' }).comboLost,
    ).toBe(0);
    expect(processor.combo).toBe(combo);
    expect(processor.score).toBe(score + 10);
    expect(processor.statistics).toMatchObject({ ignoreHit: 2, ignoreMiss: 2, smallTickMiss: 1 });
    // A tick that counts still does.
    judged({ type: 'sliderPoint', slider, point: tick, result: 'largeTickMiss' });
    expect(processor.combo).toBe(0);
  });
});

describe('judgement arithmetic', () => {
  it('maps a timing error to a result with strict windows', () => {
    const windows = { hit300: 32, hit100: 76, hit50: 120, missAfter: 120 };
    expect(resultForTimingError(0, windows)).toBe(300);
    expect(resultForTimingError(-31.9, windows)).toBe(300);
    expect(resultForTimingError(32, windows)).toBe(100);
    expect(resultForTimingError(-76, windows)).toBe(50);
    expect(resultForTimingError(120, windows)).toBeNull();
    expect(resultForTimingError(-120, windows)).toBeNull();
  });

  it('judges a slider by the share of points hit', () => {
    expect(sliderResult(2, 2)).toBe(300);
    expect(sliderResult(1, 2)).toBe(100);
    expect(sliderResult(0, 2)).toBe(0);
    expect(sliderResult(5, 10)).toBe(100);
    expect(sliderResult(4, 10)).toBe(50);
    expect(sliderResult(9, 10)).toBe(100);
    expect(sliderResult(1, 10)).toBe(50);
    expect(sliderResult(3, 7)).toBe(50);
    expect(sliderResult(4, 7)).toBe(100);
  });
});

describe('accuracy', () => {
  it('weights the results', () => {
    expect(accuracy(counts(0))).toBe(1);
    expect(accuracy(counts(10))).toBe(1);
    expect(accuracy(counts(0, 10))).toBeCloseTo(1 / 3, 12);
    expect(accuracy(counts(0, 0, 10))).toBeCloseTo(1 / 6, 12);
    expect(accuracy(counts(0, 0, 0, 10))).toBe(0);
    // (300 * 90 + 100 * 6 + 50 * 2) / (300 * 100).
    expect(accuracy(counts(90, 6, 2, 2))).toBeCloseTo(27700 / 30000, 12);
  });
});

describe('grades', () => {
  it.each<[string, HitCounts, string]>([
    ['all 300s', counts(100), 'SS'],
    ['a single 100', counts(99, 1), 'S'],
    // S: more than 90% 300s, at most 1% 50s, no miss.
    ['91% 300s', counts(91, 9), 'S'],
    ['exactly 90% 300s', counts(90, 10), 'A'],
    ['91% 300s with exactly 1% 50s', counts(91, 8, 1), 'S'],
    ['91% 300s with more than 1% 50s', counts(91, 7, 2), 'A'],
    ['99% 300s and a miss', counts(99, 0, 0, 1), 'A'],
    // A: more than 80% without a miss, or more than 90%.
    ['81% 300s, no miss', counts(81, 19), 'A'],
    ['exactly 80% 300s, no miss', counts(80, 20), 'B'],
    ['91% 300s with misses', counts(91, 0, 0, 9), 'A'],
    ['exactly 90% 300s with a miss', counts(90, 9, 0, 1), 'B'],
    // B: more than 70% without a miss, or more than 80%.
    ['71% 300s, no miss', counts(71, 29), 'B'],
    ['exactly 70% 300s, no miss', counts(70, 30), 'C'],
    ['81% 300s with misses', counts(81, 0, 0, 19), 'B'],
    ['exactly 80% 300s with a miss', counts(80, 19, 0, 1), 'C'],
    // C: more than 60%.
    ['61% 300s with misses', counts(61, 0, 0, 39), 'C'],
    ['61% 300s, no miss', counts(61, 39), 'C'],
    ['exactly 60% 300s', counts(60, 40), 'D'],
    ['exactly 60% 300s with misses', counts(60, 0, 0, 40), 'D'],
    ['nothing hit', counts(0, 0, 0, 5), 'D'],
    ['nothing judged yet', counts(0), 'SS'],
  ])('%s is %s', (_name, hitCounts, grade) => {
    expect(computeGrade(hitCounts)).toBe(grade);
  });

  it('handles ratios that are not exact in floating point', () => {
    // 9 of 10 is exactly 90%, not more.
    expect(computeGrade(counts(9, 1))).toBe('A');
    expect(computeGrade(counts(7, 3))).toBe('C');
    expect(computeGrade(counts(3, 2))).toBe('D');
    // 1 of 100 fifties is exactly 1%; 1 of 99 is more.
    expect(computeGrade(counts(99, 0, 1))).toBe('S');
    expect(computeGrade(counts(98, 0, 1))).toBe('A');
  });

  it('turns SS and S silver with Hidden or Flashlight, and nothing else', () => {
    expect(hasSilverGrades(applied('HD'))).toBe(true);
    expect(hasSilverGrades(applied('FL'))).toBe(true);
    expect(hasSilverGrades(applied('HR', 'DT', 'NF'))).toBe(false);
    expect(computeGrade(counts(100), true)).toBe('SSH');
    expect(computeGrade(counts(99, 1), true)).toBe('SH');
    expect(computeGrade(counts(85, 15), true)).toBe('A');
    expect(computeGrade(counts(0, 0, 0, 1), true)).toBe('D');
  });

  it('is reported live by the game', () => {
    const game = makeGame(
      { hitObjects: ['100,100,1000,1,0', '100,100,2000,1,0'] },
      { mods: applied('HD', 'NF') },
    );
    expect(game.grade).toBe('SSH');
    click(game, 1000, 100, 100);
    expect(game.grade).toBe('SSH');
    click(game, 2040, 100, 100); // a 100
    expect(game.grade).toBe('D'); // 50% 300s
    expect(game.accuracy).toBeCloseTo(4 / 6, 12);
  });

  it('is silver with Flashlight, as in stable', () => {
    const game = makeGame(
      { hitObjects: ['100,100,1000,1,0', '100,100,2000,1,0'] },
      { mods: applied('FL') },
    );
    click(game, 1000, 100, 100);
    expect(game.grade).toBe('SSH');
    click(game, 2040, 100, 100); // a 100
    expect(game.grade).toBe('D');
  });
});
