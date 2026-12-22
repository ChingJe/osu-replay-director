/**
 * What HR and EZ (and lazer's DA and MR) do: the difficulty settings
 * (`difficultyWithMods`), the mirroring of the objects, and the parts of
 * scoring and health that look at the settings. Expected values follow
 * from the rules as documented.
 */
import { describe, expect, it } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { difficultyWithMods, processBeatmap } from '../src/objects/process.ts';
import type { HitObject, ProcessedBeatmap } from '../src/objects/types.ts';
import { StableHealthProcessor } from '../src/rules/stable/health-processor.ts';
import { StableScoreProcessor } from '../src/rules/stable/score-processor.ts';
import { spinnerDuration, spinnerHalfSpins } from '../src/rules/stable/spinner.ts';
import { osu, expectPoint, sliderAt } from './process-fixture.ts';
import type { OsuOptions } from './process-fixture.ts';
import { applied } from './mods.ts';

const SETTINGS = {
  hpDrainRate: 6,
  circleSize: 4,
  overallDifficulty: 8,
  approachRate: 9,
  sliderMultiplier: 1.4,
  sliderTickRate: 1,
};

function processWith(options: OsuOptions, ...acronyms: string[]): ProcessedBeatmap {
  return processBeatmap(parseBeatmap(osu(options), 'stable'), { mods: applied(...acronyms) });
}

describe('difficultyWithMods', () => {
  it('multiplies CS by 1.3 and AR, OD and HP by 1.4 with HR, at most 10', () => {
    expect(difficultyWithMods(SETTINGS, applied('HR'))).toEqual({
      ...SETTINGS,
      // Single-precision products, as both clients compute them.
      circleSize: Math.fround(4 * Math.fround(1.3)),
      approachRate: 10,
      overallDifficulty: 10,
      hpDrainRate: Math.fround(6 * Math.fround(1.4)),
    });
    expect(difficultyWithMods({ ...SETTINGS, circleSize: 8 }, applied('HR')).circleSize).toBe(10);
  });

  it('halves CS, AR, OD and HP with EZ', () => {
    expect(difficultyWithMods({ ...SETTINGS, approachRate: 9.3 }, applied('EZ'))).toEqual({
      ...SETTINGS,
      circleSize: 2,
      approachRate: Math.fround(Math.fround(9.3) * 0.5),
      overallDifficulty: 4,
      hpDrainRate: 3,
    });
  });

  it('sets what Difficulty Adjust sets, within its extended limits', () => {
    const da = (settings: Record<string, number | boolean>) =>
      difficultyWithMods(SETTINGS, [{ acronym: 'DA', settings }]);
    expect(da({ overall_difficulty: 9.5, circle_size: 5 })).toEqual({
      ...SETTINGS,
      overallDifficulty: 9.5,
      circleSize: 5,
    });
    expect(da({ approach_rate: 10.5, extended_limits: true }).approachRate).toBe(10.5);
    expect(da({ approach_rate: 12, extended_limits: true }).approachRate).toBe(11);
    expect(da({ overall_difficulty: 12, extended_limits: true }).overallDifficulty).toBe(11);
    // The approach rate goes down to -10, nothing else below 0.
    expect(da({ approach_rate: -5, extended_limits: true }).approachRate).toBe(-5);
    expect(da({ approach_rate: -12, extended_limits: true }).approachRate).toBe(-10);
    expect(da({ circle_size: -5, extended_limits: true }).circleSize).toBe(0);
    // Lazer keeps a stored value within the extended limits even without
    // `extended_limits` (its setting widens its range to hold it).
    expect(da({ approach_rate: 10.5 }).approachRate).toBe(10.5);
    expect(da({ approach_rate: -5 }).approachRate).toBe(-5);
    expect(da({ circle_size: 12 }).circleSize).toBe(11);
    // Single precision, as lazer keeps the settings.
    expect(da({ approach_rate: 9.3 }).approachRate).toBe(Math.fround(9.3));
  });

  it('leaves the settings alone without either', () => {
    expect(difficultyWithMods(SETTINGS, applied('HD', 'DT'))).toBe(SETTINGS);
  });

  it("clamps the file's settings to their ranges before changing them", () => {
    const outOfRange = { ...SETTINGS, approachRate: 12, overallDifficulty: -1 };
    expect(difficultyWithMods(outOfRange, applied('EZ'))).toMatchObject({
      approachRate: 5,
      overallDifficulty: 0,
    });
  });
});

describe('processBeatmap with HR and EZ', () => {
  const circleAndSlider = {
    hitObjects: ['100,100,1000,1,0', '200,300,2000,2,0,L|300:350,1,100'],
  };

  it('keeps the settings of the file as the base difficulty', () => {
    const hardRock = processWith(circleAndSlider, 'HR');
    const plain = processWith(circleAndSlider);
    expect(hardRock.baseDifficulty).toEqual(plain.difficulty);
    expect(hardRock.difficulty.overallDifficulty).toBe(10);
    expect(hardRock.difficulty.preempt).toBe(450);
    expect(processWith(circleAndSlider, 'EZ').difficulty.preempt).toBe(
      // AR 4.5: 1200 + 600 x 0.1.
      1260,
    );
  });

  it('mirrors every object top to bottom with HR', () => {
    const beatmap = processWith(circleAndSlider, 'HR');
    expectPoint(beatmap.hitObjects[0]!.position, 100, 284);
    const slider = sliderAt(beatmap, 1);
    expectPoint(slider.position, 200, 84);
    // The path heads down-right in the file, so up-right once mirrored.
    const plainEnd = sliderAt(processWith(circleAndSlider), 1).endPosition;
    expectPoint(slider.endPosition, plainEnd.x, 384 - plainEnd.y, 4);
    const tail = slider.events.find((event) => event.kind === 'tail')!;
    expectPoint(tail.stackedPosition, plainEnd.x, 384 - plainEnd.y, 4);
  });

  it('mirrors the objects with Mirror, left to right unless set otherwise', () => {
    const position = (settings?: Record<string, string>) =>
      processBeatmap(parseBeatmap(osu({ hitObjects: ['100,100,1000,1,0'] }), 'stable'), {
        mods: [settings ? { acronym: 'MR', settings } : { acronym: 'MR' }],
      }).hitObjects[0]!.position;
    expect(position()).toEqual({ x: 412, y: 100 });
    expect(position({ reflection: '1' })).toEqual({ x: 100, y: 284 });
    expect(position({ reflection: '2' })).toEqual({ x: 412, y: 284 });
  });

  it('stacks mirrored objects up and left, like unmirrored ones', () => {
    const stack = { hitObjects: ['100,100,1000,1,0', '100,100,1100,1,0'] };
    const top = (beatmap: ProcessedBeatmap): HitObject => beatmap.hitObjects[0]!;
    const beatmap = processWith(stack, 'HR');
    expect(top(beatmap).stackHeight).toBe(1);
    const offset = top(beatmap).stackOffset;
    expect(offset.x).toBeLessThan(0);
    expect(offset.y).toBe(offset.x);
    expectPoint(top(beatmap).stackedPosition, 100 + offset.x, 284 + offset.x);
  });
});

describe('scoring and health with HR and EZ', () => {
  const map = { hitObjects: ['100,100,1000,1,0', '200,200,30000,1,0'] };

  it('computes the ScoreV1 difficulty multiplier from the settings of the file', () => {
    const plain = processWith(map);
    const multiplierOf = (beatmap: ProcessedBeatmap, ...acronyms: string[]) =>
      new StableScoreProcessor(beatmap, applied(...acronyms)).difficultyMultiplier;
    expect(multiplierOf(processWith(map, 'HR'), 'HR')).toBe(multiplierOf(plain));
    expect(multiplierOf(processWith(map, 'EZ'), 'EZ')).toBe(multiplierOf(plain));
  });

  it('turns the spinners by the changed OD', () => {
    const spinner = { hitObjects: ['256,192,1000,12,0,3000'] };
    const halfSpins = (beatmap: ProcessedBeatmap) =>
      spinnerHalfSpins(
        spinnerDuration(beatmap.hitObjects[0]!),
        beatmap.difficulty.overallDifficulty,
      );
    // 2 s: 7.5 half rotations a second at OD 10 (HR), 4.6 at OD 4 (EZ).
    expect(halfSpins(processWith(spinner, 'HR'))).toBe(15);
    expect(halfSpins(processWith(spinner, 'EZ'))).toBe(9);
  });

  it('gives EZ two extra lives, each restoring 80 % of the bar', () => {
    // HP 3 with EZ: a miss costs DifficultyRange(3, 6, 25, 40) = 17.4 of 200.
    const beatmap = processWith(map, 'EZ');
    const circle = beatmap.hitObjects[0]!;
    const miss = { type: 'object', object: circle, result: 0 } as const;
    const missesUntilFail = (...acronyms: string[]) => {
      const health = new StableHealthProcessor(beatmap, {
        decidesFail: true,
        mods: applied(...acronyms),
        oldSpinners: false,
        spinnerHalfSpins: () => 0,
      });
      // Long before the first object: no drain.
      for (let misses = 1; misses <= 100; misses++) {
        if (health.apply(miss, -10_000)) return misses;
      }
      return null;
    };
    // 200 / 17.4: the 12th miss empties the bar.
    expect(missesUntilFail()).toBe(12);
    // Then 160 / 17.4 twice: 10 more misses each.
    expect(missesUntilFail('EZ')).toBe(12 + 10 + 10);
    expect(missesUntilFail('EZ', 'NF')).toBeNull();
  });
});
