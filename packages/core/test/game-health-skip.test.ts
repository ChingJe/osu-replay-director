import { describe, expect, it } from 'vitest';
import { skipTargetTime } from '../src/game/game.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import { drainRanges, timeAfterWithinRanges, timeWithinRanges } from '../src/rules/drain-ranges.ts';
import {
  HEALTH_CONSTANTS,
  healthChangeForResult,
  healthChangeForSliderPoint,
  healthDrainPerMs,
  healthGainFactor,
} from '../src/rules/stable/health.ts';
import {
  click,
  judgements,
  makeGame,
  makeMap,
  ofType,
  sliderOf,
  stableScoring,
} from './game-helpers.ts';
import { applied } from './mods.ts';

// At HP 6: drain 0.045 per second, g = 0.7, 300 +0.035, 100 +0.0175, 50 +0.0035,
// miss -0.112, slider point +0.0105 / -0.056.

describe('health rules', () => {
  it('has the documented constants', () => {
    expect(HEALTH_CONSTANTS).toEqual({
      initial: 1,
      drainBase: 0.015,
      drainPerHp: 0.005,
      gainReductionPerHp: 0.05,
      gain300: 0.05,
      gain100: 0.025,
      gain50: 0.005,
      missBase: 0.04,
      missPerHp: 0.012,
      sliderPointGain: 0.015,
      sliderPointMissBase: 0.02,
      sliderPointMissPerHp: 0.006,
    });
  });

  it('computes drain and judgement changes from HP', () => {
    expect(healthDrainPerMs(0) * 1000).toBeCloseTo(0.015, 12);
    expect(healthDrainPerMs(6) * 1000).toBeCloseTo(0.045, 12);
    expect(healthDrainPerMs(10) * 1000).toBeCloseTo(0.065, 12);
    expect(healthGainFactor(0)).toBe(1);
    expect(healthGainFactor(6)).toBeCloseTo(0.7, 12);
    expect(healthGainFactor(10)).toBeCloseTo(0.5, 12);
    expect(healthChangeForResult(300, 6)).toBeCloseTo(0.035, 12);
    expect(healthChangeForResult(100, 6)).toBeCloseTo(0.0175, 12);
    expect(healthChangeForResult(50, 6)).toBeCloseTo(0.0035, 12);
    expect(healthChangeForResult(50, 0)).toBeCloseTo(0.005, 12);
    expect(healthChangeForResult(0, 6)).toBeCloseTo(-0.112, 12);
    expect(healthChangeForResult(0, 0)).toBeCloseTo(-0.04, 12);
    expect(healthChangeForResult(300, 10)).toBeCloseTo(0.025, 12);
    expect(healthChangeForSliderPoint(true, 6)).toBeCloseTo(0.0105, 12);
    expect(healthChangeForSliderPoint(false, 6)).toBeCloseTo(-0.056, 12);
    expect(healthChangeForSliderPoint(false, 0)).toBeCloseTo(-0.02, 12);
  });

  it('cuts breaks out of the drain time', () => {
    expect(drainRanges(1000, 10_000, [])).toEqual([{ start: 1000, end: 10_000 }]);
    expect(drainRanges(1000, 1000, [])).toEqual([]);
    const ranges = drainRanges(1000, 10_000, [
      { startTime: 6000, endTime: 7000 },
      { startTime: 2000, endTime: 4000 },
      { startTime: 9500, endTime: 12_000 },
      { startTime: 0, endTime: 500 },
    ]);
    expect(ranges).toEqual([
      { start: 1000, end: 2000 },
      { start: 4000, end: 6000 },
      { start: 7000, end: 9500 },
    ]);
    expect(timeWithinRanges(ranges, 0, 20_000)).toBe(5500);
    expect(timeWithinRanges(ranges, 1500, 5000)).toBe(1500);
    expect(timeWithinRanges(ranges, 2500, 3500)).toBe(0);
    expect(timeWithinRanges(ranges, Number.NEGATIVE_INFINITY, 1500)).toBe(500);
    expect(timeAfterWithinRanges(ranges, 1500, 1500)).toBe(5000);
    expect(timeAfterWithinRanges(ranges, 0, 5500)).toBe(9500);
    expect(timeAfterWithinRanges(ranges, 0, 5501)).toBeNull();
  });
});

describe('health in the game', () => {
  // Circles at 1000 and 11000 with a break from 3000 to 8000.
  const WITH_BREAK = {
    events: ['2,3000,8000'],
    hitObjects: ['100,100,1000,1,0', '100,100,11000,1,0'],
  };

  it('starts full and does not drain before the first object', () => {
    const game = makeGame(WITH_BREAK);
    expect(game.health).toBe(1);
    game.advance(-5000);
    game.advance(999);
    expect(game.health).toBe(1);
  });

  it('drains between the first and the last object, pausing in breaks', () => {
    const game = makeGame(WITH_BREAK);
    click(game, 1000, 100, 100); // +0.035, capped at 1
    expect(game.health).toBe(1);
    game.advance(2000);
    expect(game.health).toBeCloseTo(1 - 0.045, 12);
    game.advance(3000);
    expect(game.health).toBeCloseTo(1 - 2 * 0.045, 12);
    game.advance(5000);
    game.advance(8000);
    expect(game.health).toBeCloseTo(1 - 2 * 0.045, 12);
    game.advance(10_999);
    expect(game.health).toBeCloseTo(1 - 4.999 * 0.045, 12);
    click(game, 11_000, 100, 100);
    expect(game.health).toBeCloseTo(1 - 5 * 0.045 + 0.035, 12);
    expect(game.finished).toBe(true);
  });

  it('does not drain after the last object', () => {
    const game = makeGame(WITH_BREAK, { mods: applied('NF') });
    click(game, 1000, 100, 100);
    game.advance(11_050);
    expect(game.health).toBeCloseTo(1 - 5 * 0.045, 12);
    // The last circle is missed at 11120; only the miss costs health.
    game.advance(20_000);
    expect(game.health).toBeCloseTo(1 - 5 * 0.045 - 0.112, 12);
  });

  it('drains during a slider or spinner up to the end of the last object', () => {
    const game = makeGame(
      { od: 0, hitObjects: ['256,192,1000,12,0,3000'] },
      { mods: applied('NF') },
    );
    game.advance(2999);
    expect(game.health).toBeCloseTo(1 - 1.999 * 0.045, 12);
    game.advance(3000);
    expect(game.health).toBeCloseTo(1 - 2 * 0.045 - 0.112, 12);
  });

  it('gives the same health however often it is advanced', () => {
    const coarse = makeGame(WITH_BREAK, { mods: applied('NF') });
    coarse.advance(10_500);
    const fine = makeGame(WITH_BREAK, { mods: applied('NF') });
    for (let time = 0; time <= 10_500; time += 3.7) fine.advance(time);
    fine.advance(10_500);
    expect(fine.health).toBe(coarse.health);
  });

  it.each([
    [0, 0.035], // 300
    [40, 0.0175], // 100
    [80, 0.0035], // 50
  ])('a circle hit %d ms late changes health by %d', (error, change) => {
    // A first circle is missed to make room below the cap.
    const game = makeGame(
      { hitObjects: ['300,300,0,1,0', '100,100,1000,1,0', '300,300,1000,1,0'] },
      { mods: applied('NF') },
    );
    game.advance(999);
    const before = game.health;
    expect(before).toBeCloseTo(1 - 0.112 - 0.999 * 0.045, 12);
    game.advance(1000 + error);
    const drained = game.health;
    click(game, 1000 + error, 100, 100);
    expect(game.health - drained).toBeCloseTo(change, 12);
  });

  it('a miss costs 0.04 + 0.012 x HP', () => {
    const game = makeGame({ hitObjects: ['100,100,1000,1,0'] }, { mods: applied('NF') });
    game.advance(2000);
    // 120 ms of drain is not possible here: the only object is also the last.
    expect(game.health).toBeCloseTo(1 - 0.112, 12);
  });

  it('slider points change health: head, ticks and repeats but not the tail', () => {
    // 350 px slider: head 1000, ticks 1500 and 2000, tail 2214, end 2250.
    const slider = '100,100,1000,2,0,L|450:100,1,350';
    const game = makeGame({ hitObjects: ['300,300,0,1,0', slider] }, { mods: applied('NF') });
    game.advance(999.999);
    const changeAt = (run: () => void): number => {
      const before = game.health;
      const from = game.time;
      run();
      // Take the drain over the elapsed time back out.
      return game.health - before + (game.time - from) * 0.000045;
    };
    const ball = (time: number) => sliderBallPositionAt(sliderOf(game, 1), time);

    // Head hit.
    expect(changeAt(() => click(game, 1000, 100, 100))).toBeCloseTo(0.0105, 9);
    // First tick missed (nobody is holding).
    expect(changeAt(() => game.advance(1500))).toBeCloseTo(-0.056, 9);
    // Second tick hit.
    game.moveCursor(1990, ball(1990).x, ball(1990).y);
    game.press(1990, 'k1');
    expect(changeAt(() => game.advance(2000))).toBeCloseTo(0.0105, 9);
    // Tail hit: nothing.
    expect(changeAt(() => game.advance(2214))).toBeCloseTo(0, 9);
    expect(game.objects[1]).toMatchObject({ points: [true, false, true, true] });
    // Slider result 100 (3 of 4): +0.0175.
    expect(changeAt(() => game.advance(2250))).toBeCloseTo(0.0175, 9);
  });

  it('a missed slider head costs the slider point amount', () => {
    const game = makeGame(
      { hitObjects: ['100,100,1000,2,0,L|450:100,1,350', '300,300,9000,1,0'] },
      { mods: applied('NF') },
    );
    game.advance(1119.999);
    const before = game.health;
    game.advance(1120);
    expect(game.health - before).toBeCloseTo(-0.056, 6);
  });

  it('never exceeds 1', () => {
    const game = makeGame({ hp: 0, hitObjects: ['100,100,1000,1,0', '100,100,1010,1,0'] });
    click(game, 1000, 100, 100);
    click(game, 1010, 100, 100, 'k2');
    expect(game.health).toBe(1);
  });
});

describe('failing', () => {
  // Two circles a minute apart: drain alone empties the bar after 1 / 0.045 s.
  const LONG_GAP = { hitObjects: ['100,100,1000,1,0', '100,100,61000,1,0'] };
  const FAIL_TIME = 1000 + 1000 / 0.045;

  it('fails at the exact moment drain empties the bar, however large the step', () => {
    const game = makeGame(LONG_GAP);
    click(game, 1000, 100, 100);
    expect(game.advance(23_222)).toEqual([]);
    expect(game.failed).toBe(false);
    const events = game.advance(1_000_000);
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('failed');
    expect(events[0]!.time).toBeCloseTo(FAIL_TIME, 6);
    expect(game.failed).toBe(true);
    expect(game.finished).toBe(false);
    expect(game.health).toBe(0);
    expect(game.time).toBeCloseTo(FAIL_TIME, 6);
    // Nothing after the failure was processed.
    expect(game.objects[1]!.result).toBeNull();
    expect(game.counts.countMiss).toBe(0);
  });

  it('ignores everything after failing', () => {
    const game = makeGame(LONG_GAP);
    click(game, 1000, 100, 100);
    game.advance(30_000);
    expect(game.failed).toBe(true);
    const before = game.snapshot();
    expect(game.advance(70_000)).toEqual([]);
    expect(click(game, 61_000, 100, 100)).toEqual([]);
    expect(game.skip()).toBeNull();
    expect(game.snapshot()).toEqual(before);
  });

  it('with NF health stays at 0 and the game goes on', () => {
    const game = makeGame(LONG_GAP, { mods: applied('NF') });
    click(game, 1000, 100, 100);
    game.advance(30_000);
    expect(game.health).toBe(0);
    expect(game.failed).toBe(false);
    game.advance(60_999);
    expect(game.health).toBe(0);
    // Health can be regained from 0.
    const events = click(game, 61_000, 100, 100);
    expect(judgements(events)).toMatchObject([{ result: 300 }]);
    expect(game.health).toBeCloseTo(0.035, 12);
    expect(game.finished).toBe(true);
    expect(ofType(events, 'failed')).toEqual([]);
  });

  it('fails on the miss that empties the bar', () => {
    // Ten circles 10 ms apart: nine misses of 0.112 empty the bar.
    const hitObjects = Array.from({ length: 10 }, (_, i) => `100,100,${1000 + i * 10},1,0`);
    const game = makeGame({ hitObjects });
    const events = game.advance(5000);
    expect(events.at(-1)).toEqual({ type: 'failed', time: 1200 });
    expect(judgements(events)).toHaveLength(9);
    expect(judgements(events).at(-1)).toMatchObject({ objectIndex: 8, time: 1200, result: 0 });
    expect(game.counts.countMiss).toBe(9);
    expect(game.objects[9]!.result).toBeNull();
    expect(game.failed).toBe(true);
    expect(game.health).toBe(0);
  });

  it('failing on the last object is a failure, not a completion', () => {
    const hitObjects = Array.from({ length: 9 }, (_, i) => `100,100,${1000 + i * 10},1,0`);
    const game = makeGame({ hitObjects });
    const events = game.advance(5000);
    expect(events.at(-1)!.type).toBe('failed');
    expect(ofType(events, 'completed')).toEqual([]);
    expect(game.finished).toBe(false);
  });

  it('with NF the same misses complete the map', () => {
    const hitObjects = Array.from({ length: 10 }, (_, i) => `100,100,${1000 + i * 10},1,0`);
    const game = makeGame({ hitObjects }, { mods: applied('NF') });
    const events = game.advance(5000);
    expect(ofType(events, 'failed')).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'completed', time: 1210 });
    expect(game.counts.countMiss).toBe(10);
    expect(game.health).toBe(0);
    expect(stableScoring(game).modMultiplier).toBe(0.5);
  });
});

describe('skip', () => {
  const LATE_START = { hitObjects: ['100,100,10000,1,0', '200,100,10500,1,0'] };

  it('targets max(2000, preempt) before the first object', () => {
    expect(skipTargetTime(makeMap(LATE_START))).toBe(8000);
    // AR 0: preempt 1800, still below 2000.
    expect(skipTargetTime(makeMap({ ...LATE_START, ar: 0 }))).toBe(8000);
    expect(skipTargetTime(makeMap({ hitObjects: ['100,100,500,1,0'] }))).toBe(-1500);
    expect(skipTargetTime(makeMap({ hitObjects: [] }))).toBeNull();
    // A preempt above 2000 (not reachable with AR 0-10) would be used instead.
    const map = makeMap(LATE_START);
    const slow = { ...map, difficulty: { ...map.difficulty, preempt: 2500 } };
    expect(skipTargetTime(slow)).toBe(7500);
  });

  it('is available from the start until the target time', () => {
    const game = makeGame(LATE_START);
    expect(game.skipTime).toBe(8000);
    expect(game.canSkip()).toBe(true);
    expect(game.canSkip(-2000)).toBe(true);
    expect(game.canSkip(7999.9)).toBe(true);
    expect(game.canSkip(8000)).toBe(false);
    expect(game.canSkip(9000)).toBe(false);
    game.advance(5000);
    expect(game.canSkip()).toBe(true);
    // The engine's own time counts when it is ahead of the one given.
    game.advance(8000);
    expect(game.canSkip()).toBe(false);
    expect(game.canSkip(1000)).toBe(false);
    expect(game.skip()).toBeNull();
    expect(game.time).toBe(8000);
  });

  it('is not available when the map starts within the lead time', () => {
    const game = makeGame({ hitObjects: ['100,100,500,1,0'] });
    game.advance(0);
    expect(game.skipTime).toBe(-1500);
    expect(game.canSkip()).toBe(false);
    // A negative start time before the target can still be skipped.
    const early = makeGame({ hitObjects: ['100,100,500,1,0'] });
    early.advance(-3000);
    expect(early.canSkip()).toBe(true);
    expect(early.skip()).toBe(-1500);
  });

  it('has no target on an empty beatmap', () => {
    const game = makeGame({ hitObjects: [] });
    expect(game.skipTime).toBeNull();
    expect(game.canSkip()).toBe(false);
    expect(game.skip()).toBeNull();
  });

  it('moves the engine to the target and returns it', () => {
    const game = makeGame(LATE_START);
    game.advance(1000);
    expect(game.skip(1200)).toBe(8000);
    expect(game.time).toBe(8000);
    expect(game.canSkip()).toBe(false);
    expect(game.skip()).toBeNull();
  });

  it('does not skip when the given time is already past the target', () => {
    const game = makeGame(LATE_START);
    game.advance(1000);
    expect(game.skip(8500)).toBeNull();
    expect(game.time).toBe(1000);
  });

  it('changes nothing about score, health and judgement', () => {
    const play = (skip: boolean) => {
      const game = makeGame(LATE_START);
      game.moveCursor(0, 50, 50);
      game.press(100, 'k1'); // a key held across the skip
      if (skip) {
        expect(game.skip(150)).toBe(8000);
        expect(game.snapshot()).toMatchObject({ score: 0, combo: 0, health: 1, held: true });
        expect(game.objects.every((state) => state.result === null)).toBe(true);
      }
      const events = [
        ...game.release(8100, 'k1'),
        ...click(game, 10_000, 100, 100),
        ...click(game, 10_540, 200, 100, 'k2'),
      ];
      return { events, snapshot: game.snapshot() };
    };
    const skipped = play(true);
    const waited = play(false);
    expect(skipped).toEqual(waited);
    expect(judgements(skipped.events).map((event) => event.result)).toEqual([300, 100]);
    expect(skipped.snapshot.finished).toBe(true);
  });

  it('inputs from before the skip target are treated as happening at it', () => {
    const game = makeGame(LATE_START);
    game.skip(0);
    game.moveCursor(500, 100, 100);
    expect(game.time).toBe(8000);
    expect(game.cursor).toEqual({ x: 100, y: 100 });
  });
});
