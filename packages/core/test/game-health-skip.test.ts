import { describe, expect, it } from 'vitest';
import { skipTargetTime } from '../src/game/game.ts';
import type { Game } from '../src/game/game.ts';
import { createRules } from '../src/rules/create.ts';
import type { GameEvent } from '../src/game/types.ts';
import {
  MAX_HEALTH,
  computeDrain,
  drainBetween,
  drainSegments,
  healthChange,
} from '../src/rules/stable/health.ts';
import { click, judgements, makeGame, makeMap, ofType, stableScoring } from './game-helpers.ts';
import { applied } from './mods.ts';

/** A frame at `time` that holds nothing, far from every object. */
function idle(game: Game, time: number): GameEvent[] {
  return game.applyFrame({ time, position: { x: 0, y: 0 }, keys: [] });
}

const ONE = { normal: 1, comboEnd: 1 };

describe('health rules', () => {
  it('changes health by the judgement, gains scaled by the multipliers', () => {
    // HP 6: a miss costs DifficultyRange(6, -6, -25, -40) = -28, a missed
    // slider point DifficultyRange(6, -4, -15, -28) = -17.6, out of 200.
    expect(healthChange({ kind: 'object', result: 0 }, 6, ONE)).toBeCloseTo(-28, 12);
    expect(healthChange({ kind: 'sliderEdge', hit: false }, 6, ONE)).toBeCloseTo(-17.6, 12);
    expect(healthChange({ kind: 'sliderTick', hit: false }, 6, ONE)).toBeCloseTo(-17.6, 12);
    expect(healthChange({ kind: 'object', result: 300 }, 6, ONE)).toBe(6);
    // 100 and 50: 8 times more at HP 0, the same from HP 5 on.
    expect(healthChange({ kind: 'object', result: 100 }, 6, ONE)).toBeCloseTo(2.2, 12);
    expect(healthChange({ kind: 'object', result: 100 }, 0, ONE)).toBeCloseTo(17.6, 12);
    expect(healthChange({ kind: 'object', result: 50 }, 6, ONE)).toBeCloseTo(0.4, 12);
    expect(healthChange({ kind: 'object', result: 50 }, 2.5, ONE)).toBeCloseTo(1.8, 12);
    expect(healthChange({ kind: 'sliderEdge', hit: true }, 6, ONE)).toBe(4);
    expect(healthChange({ kind: 'sliderTick', hit: true }, 6, ONE)).toBe(3);
    expect(healthChange({ kind: 'spin', bonus: false }, 6, ONE)).toBe(1.7);
    expect(healthChange({ kind: 'spin', bonus: true }, 6, ONE)).toBe(2);
    expect(healthChange({ kind: 'comboEnd', grade: 'perfect' }, 6, ONE)).toBe(14);
    expect(healthChange({ kind: 'comboEnd', grade: 'good' }, 6, ONE)).toBe(10);
    expect(healthChange({ kind: 'comboEnd', grade: 'other' }, 6, ONE)).toBe(6);
    const scaled = { normal: 1.5, comboEnd: 2 };
    expect(healthChange({ kind: 'object', result: 300 }, 6, scaled)).toBe(9);
    expect(healthChange({ kind: 'sliderTick', hit: true }, 6, scaled)).toBe(4.5);
    expect(healthChange({ kind: 'comboEnd', grade: 'perfect' }, 6, scaled)).toBe(28);
    expect(healthChange({ kind: 'object', result: 0 }, 6, scaled)).toBeCloseTo(-28, 12);
    expect(MAX_HEALTH).toBe(200);
  });

  it('drains from the first object minus preempt to the last end, around breaks', () => {
    // AR 9: preempt 600. Format 14: a break cuts from the end of the object
    // before it to the start of the object after it.
    const map = makeMap({
      events: ['2,3000,8000'],
      hitObjects: ['100,100,1000,1,0', '100,100,2000,1,0', '100,100,11000,1,0'],
    });
    expect(drainSegments(map, false, false)).toEqual([{ start: 400, end: 2000, scale: 1 }]);
    // Between 2000 and 11000 nothing drains; after the last object neither.
    // Under HT everything drains three quarters as fast.
    expect(drainSegments(map, true, false)[0]).toEqual({ start: 400, end: 2000, scale: 0.75 });
  });

  it('drains a quarter as fast during spinners, unless they follow the old rules', () => {
    const map = makeMap({ hitObjects: ['100,100,1000,1,0', '256,192,2000,12,0,3000'] });
    expect(drainSegments(map, false, false)).toEqual([
      { start: 400, end: 2000, scale: 1 },
      { start: 2000, end: 3000, scale: 0.25 },
    ]);
    expect(drainSegments(map, false, true)).toEqual([{ start: 400, end: 3000, scale: 1 }]);
    expect(drainBetween(drainSegments(map, false, false), 1000, 2500)).toBe(1000 + 125);
  });

  it('lowers the drain rate until a play that hits everything stays well clear of failing', () => {
    // One circle a second for a minute, at HP 5.
    const dense = makeMap({
      hp: 5,
      hitObjects: Array.from({ length: 60 }, (_, i) => `100,100,${1000 + i * 1000},1,0`),
    });
    const { drainRate, multipliers } = computeDrain(dense, () => 0);
    // The search starts at 0.05 per millisecond (a full bar in 4 s).
    expect(drainRate).toBeLessThan(0.05);
    expect(drainRate).toBeGreaterThan(0);
    expect(multipliers.normal).toBeGreaterThanOrEqual(1);
    // Hitting everything: a second's drain is less than the 6 a 300 gives
    // (the bar would not stay up otherwise).
    expect(drainRate * 1000).toBeLessThan(6 * multipliers.normal);
  });
});

describe('health in the game', () => {
  const NF = { mods: applied('NF') };

  it('starts full', () => {
    expect(makeGame({ hitObjects: ['100,100,1000,1,0'] }).health).toBe(1);
  });

  it('a miss costs DifficultyRange(HP, -6, -25, -40) of 200', () => {
    // A single object: drain from 600 ms before it (its preempt) up to its time.
    const map = { hitObjects: ['100,100,1000,1,0'] };
    const game = makeGame(map, NF);
    game.endInput(5000);
    const { drainRate } = computeDrain(game.beatmap, () => 0);
    expect(game.health).toBeCloseTo(1 - (600 * drainRate + 28) / 200, 12);
  });

  it('drains between judgements, the same however often it is advanced', () => {
    const map = { hitObjects: ['100,100,1000,1,0', '100,100,9000,1,0'] };
    const coarse = makeGame(map, NF);
    idle(coarse, 5000);
    const fine = makeGame(map, NF);
    for (let time = 0; time <= 5000; time += 3.7) idle(fine, time);
    idle(fine, 5000);
    expect(fine.health).toBe(coarse.health);
    expect(coarse.health).toBeLessThan(1);
  });

  it('gives the last object of a combo extra by how its combo went', () => {
    // A circle missed in a first combo makes room below full health; then a
    // combo of two circles, at HP 6.
    const map = {
      hitObjects: ['300,300,1000,5,0', '100,100,2000,5,0', '200,100,2100,1,0'],
    };
    const play = (firstError: number): number => {
      const game = makeGame(map, NF);
      click(game, firstError + 2000, 100, 100);
      click(game, 2100, 200, 100, 'k2');
      return game.health * 200;
    };
    const { multipliers } = computeDrain(makeMap(map), () => 0);
    // All 300s: 6 + 6 + 14 (the combo end). A 100 first: 2.2 + 6 + 10. The
    // drain is the same: it depends on time only.
    expect(play(0) - play(40)).toBeCloseTo(3.8 * multipliers.normal + 4 * multipliers.comboEnd, 9);
    // A 50 first: 0.4 + 6 + 6.
    expect(play(0) - play(80)).toBeCloseTo(5.6 * multipliers.normal + 8 * multipliers.comboEnd, 9);
  });
});

describe('failing', () => {
  // Ten circles 10 ms apart at HP 6: each miss costs 28 of 200.
  const TEN = { hitObjects: Array.from({ length: 10 }, (_, i) => `100,100,${1000 + i * 10},1,0`) };

  it('fails on the judgement that leaves health at 0', () => {
    const game = makeGame(TEN);
    const events = game.endInput(5000);
    // Miss k comes at 1120.5 + 10 k; drain runs from 400 (the first object
    // less its preempt) to 1090 (the last object).
    const { drainRate } = computeDrain(game.beatmap, () => 0);
    let fatal = 0;
    while (200 - drainRate * (1090 - 400) - 28 * (fatal + 1) > 0) fatal++;
    const failedAt = events.findIndex((event) => event.type === 'failed');
    const beforeFail = events.slice(0, failedAt);
    expect(judgements(beforeFail)).toHaveLength(fatal + 1);
    expect(judgements(beforeFail).at(-1)).toMatchObject({ objectIndex: fatal, result: 0 });
    expect(game.failed).toBe(true);
    expect(game.finished).toBe(false);
    expect(game.health).toBe(0);
    // Stable's fail animation lets 1270 ms pass: the circles due meanwhile
    // (all the others here) are missed after the fail.
    expect(judgements(events.slice(failedAt))).toHaveLength(10 - fatal - 1);
    expect(game.counts.countMiss).toBe(10);
  });

  it('misses only what comes due within the fail animation', () => {
    // The same ten circles, then one 1300 ms after the last of them fails.
    const game = makeGame({ hitObjects: [...TEN.hitObjects, '100,100,3000,1,0'] });
    const events = game.endInput(5000);
    const failed = events.find((event) => event.type === 'failed')!;
    expect(failed.time).toBeLessThan(3000 + 120.5 - 1270);
    expect(game.counts.countMiss).toBe(10);
    expect(game.objects[10]!.result).toBeNull();
  });

  it('ignores everything after failing', () => {
    const game = makeGame(TEN);
    game.endInput(5000);
    const before = game.snapshot();
    expect(game.advance(70_000)).toEqual([]);
    expect(click(game, 61_000, 100, 100)).toEqual([]);
    expect(game.snapshot()).toEqual(before);
  });

  it('with NF the same misses complete the map', () => {
    const game = makeGame(TEN, { mods: applied('NF') });
    const events = game.endInput(5000);
    expect(ofType(events, 'failed')).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'completed', time: 1090 + 120.5 });
    expect(game.counts.countMiss).toBe(10);
    expect(game.health).toBe(0);
    expect(stableScoring(game).modMultiplier).toBe(0.5);
  });

  it('does not fail when drain alone empties the bar; a hit brings it back, a miss fails', () => {
    // A circle every 100 ms for 10 s.
    const map = makeMap({
      hitObjects: Array.from({ length: 100 }, (_, i) => `100,100,${1000 + i * 100},1,0`),
    });
    const judged = (index: number, result: 300 | 0) =>
      ({ type: 'object', object: map.hitObjects[index]!, result }) as const;
    const lowered = (mods: string[] = []) => {
      const health = createRules({
        client: 'stable',
        mods: applied(...mods),
      }).createHealthProcessor(map);
      // Six misses at the first object's time leave little.
      for (let i = 0; i < 6; i++) expect(health.apply(judged(i, 0), 1000)).toBe(false);
      expect(health.value).toBeGreaterThan(0);
      // Draining for the rest of the map empties the bar without failing.
      expect(health.drainTo(10_000, 1000)).toBeNull();
      expect(health.value).toBe(0);
      return health;
    };
    const hit = lowered();
    expect(hit.apply(judged(90, 300), 10_000)).toBe(false);
    expect(hit.value).toBeGreaterThan(0);
    expect(lowered().apply(judged(90, 0), 10_000)).toBe(true);
    expect(lowered(['NF']).apply(judged(90, 0), 10_000)).toBe(false);
  });

  it('with SD fails on any combo break but not a missed slider tail', () => {
    const map = {
      hitObjects: ['100,100,1000,1,0', '100,200,2000,2,0,L|450:200,1,350', '300,300,4000,1,0'],
    };
    const game = makeGame(map, { mods: applied('SD') });
    click(game, 1000, 100, 100);
    // The slider's head is clicked, then left alone: its first tick breaks the combo.
    click(game, 2000, 100, 200);
    const events = idle(game, 2600);
    expect(events.find((event) => event.type === 'failed')).toBeDefined();
    expect(ofType(events, 'sliderPoint')).toMatchObject([{ kind: 'tick', hit: false }]);
  });

  it('with PF fails on a 100', () => {
    const game = makeGame(TEN, { mods: applied('PF') });
    const events = click(game, 1040, 100, 100);
    // Circle 0 is hit 40 ms late: a 100.
    expect(judgements(events)[0]).toMatchObject({ objectIndex: 0, result: 100 });
    expect(game.failed).toBe(true);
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
