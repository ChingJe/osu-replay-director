/**
 * Stable's fail animation (how long it lasts, what it judges) and failing
 * by what a replay records instead of by health.
 */
import { describe, expect, it } from 'vitest';
import type { Game } from '../src/game/game.ts';
import type { GameEvent } from '../src/game/types.ts';
import { replayRulesOptions } from '../src/replay/rules-options.ts';
import { createRules } from '../src/rules/create.ts';
import type { RulesOptions } from '../src/rules/create.ts';
import { judgements, makeGame, ofType } from './game-helpers.ts';
import { applied } from './mods.ts';

/** A frame at `time` that holds nothing, far from every object. */
function idle(game: Game, time: number): GameEvent[] {
  return game.applyFrame({ time, position: { x: 0, y: 0 }, keys: [] });
}

// Ten circles 10 ms apart at HP 6, all missed: the play fails on one of them.
const TEN = Array.from({ length: 10 }, (_, i) => `100,100,${1000 + i * 10},1,0`);

/** When the ten circles' misses fail the play (nothing else changes it). */
function failTime(): number {
  const events = makeGame({ hitObjects: TEN }).endInput(5000);
  return events.find((event) => event.type === 'failed')!.time;
}

/** The ten circles, then `extra`; all missed by `endInput`. */
function failedGame(extra: string[], rules: RulesOptions = { client: 'stable' }): Game {
  const game = makeGame({ hitObjects: [...TEN, ...extra] }, { rules: createRules(rules) });
  game.endInput(10_000);
  return game;
}

describe("stable's fail animation", () => {
  it('marks the play failed, so that its grade is F', () => {
    const game = failedGame([]);
    expect(game.failed).toBe(true);
    expect(game.markedFailed).toBe(true);
    expect(game.grade).toBe('F');
    expect(makeGame({ hitObjects: TEN }).grade).not.toBe('F');
  });

  it('lasts 1240 ms of real time', () => {
    expect(createRules({ client: 'stable' }).failAnimation).toBe(1240);
  });

  it('lets the beatmap run 1.5 times as far under DT, 0.75 times under HT', () => {
    const fail = failTime();
    const { missAfter } = createRules({ client: 'stable' }).hitWindows(
      makeGame({ hitObjects: TEN }).beatmap.difficulty,
    );
    // A circle due (its 50 window over) 1500 ms after the fail: past 1240 ms,
    // within 1.5 x 1240 = 1860 ms.
    const late = `100,100,${Math.round(fail + 1500 - missAfter)},1,0`;
    expect(failedGame([late]).objects[10]!.result).toBeNull();
    const dt = failedGame([late], { client: 'stable', mods: applied('DT') });
    expect(dt.failed).toBe(true);
    expect(dt.objects[10]!.result).toBe(0);
    // One due 1000 ms after the fail: within 1240 ms, past 0.75 x 1240 = 930 ms.
    const soon = `100,100,${Math.round(fail + 1000 - missAfter)},1,0`;
    expect(failedGame([soon]).objects[10]!.result).toBe(0);
    const ht = failedGame([soon], { client: 'stable', mods: applied('HT') });
    expect(ht.failed).toBe(true);
    expect(ht.objects[10]!.result).toBeNull();
  });

  it('judges a slider whose head was never judged at its end, not by its head', () => {
    const fail = failTime();
    // Its head's deadline is within the animation, its end is not.
    const start = Math.round(fail + 600);
    const game = failedGame([`100,300,${start},2,0,L|450:300,1,700`]);
    const slider = game.beatmap.hitObjects[10]!;
    expect(slider.endTime - fail).toBeGreaterThan(1240);
    expect(game.objects[10]!.result).toBeNull();
    // A shorter one ends within it: a miss at its end.
    const short = failedGame([`100,300,${start},2,0,L|200:300,1,100`]);
    const events = makeGame(
      { hitObjects: [...TEN, `100,300,${start},2,0,L|200:300,1,100`] },
      { rules: createRules({ client: 'stable' }) },
    ).endInput(10_000);
    expect(short.objects[10]!.result).toBe(0);
    const end = short.beatmap.hitObjects[10]!.endTime;
    expect(end - fail).toBeLessThan(1240);
    expect(judgements(events).at(-1)).toMatchObject({ objectIndex: 10, result: 0 });
    expect(judgements(events).at(-1)!.time).toBeGreaterThan(start + 200);
  });
});

describe('failing as a replay records it', () => {
  const stable = (recordedFail: boolean, mods: string[] = []) =>
    createRules({ client: 'stable', mods: applied(...mods), recordedFail });

  it('fails at the last frame, never before, when the replay recorded a fail', () => {
    // The circle after the ten comes long after the fail animation.
    const game = makeGame({ hitObjects: [...TEN, '100,100,9000,1,0'] }, { rules: stable(true) });
    const during = [...idle(game, 1500), ...idle(game, 4000)];
    // All ten are missed, health is empty, yet the play goes on.
    expect(judgements(during)).toHaveLength(10);
    expect(game.health).toBe(0);
    expect(ofType(during, 'failed')).toEqual([]);
    const end = game.endInput(20_000);
    expect(ofType(end, 'failed')).toEqual([{ type: 'failed', time: 4000 }]);
    expect(game.failed).toBe(true);
    expect(game.objects[10]!.result).toBeNull();
  });

  it('fails even with health left, and the animation judges what comes due', () => {
    const game = makeGame(
      { hitObjects: ['100,100,1000,1,0', '100,100,2000,1,0'] },
      { rules: stable(true) },
    );
    idle(game, 1200);
    expect(game.health).toBeGreaterThan(0);
    const end = game.endInput(20_000);
    expect(ofType(end, 'failed')).toEqual([{ type: 'failed', time: 1200 }]);
    expect(judgements(end)).toMatchObject([{ objectIndex: 1, result: 0 }]);
    // The bar shows empty from the fail on, as stable shows it.
    expect(game.health).toBe(0);
  });

  it('fails even when the last frame judges the last object', () => {
    const game = makeGame(
      { hitObjects: ['100,100,1000,1,0', '300,300,2000,1,0'] },
      { rules: stable(true) },
    );
    const press = (time: number, x: number, y: number) => [
      ...game.applyFrame({ time, position: { x, y }, keys: ['k1'] }),
      ...game.applyFrame({ time: time + 1, position: { x, y }, keys: [] }),
    ];
    press(1000, 100, 100);
    const last = press(2000, 300, 300);
    expect(judgements(last)).toMatchObject([{ objectIndex: 1, result: 300 }]);
    expect(ofType(last, 'completed')).toEqual([]);
    const end = game.endInput(20_000);
    expect(end.map((event) => event.type)).toEqual(['failed']);
    expect(end[0]).toEqual({ type: 'failed', time: 2001 });
    expect(game.failed).toBe(true);
    expect(game.finished).toBe(false);
    expect(game.health).toBe(0);
  });

  it('keeps the emptied bar empty, whatever is judged after', () => {
    for (const client of ['stable', 'lazer'] as const) {
      const game = makeGame({ hitObjects: TEN }, { rules: createRules({ client }) });
      const health = game.healthProcessor;
      health.empty();
      const object = game.beatmap.hitObjects[0]!;
      expect(health.apply({ type: 'object', object, result: 300 }, 1000)).toBe(false);
      expect(health.drainTo(2000, 1000)).toBeNull();
      expect(health.value).toBe(0);
    }
  });

  it('does not fail on health when the replay recorded no fail', () => {
    const game = makeGame({ hitObjects: TEN }, { rules: stable(false) });
    const events = game.endInput(10_000);
    expect(ofType(events, 'failed')).toEqual([]);
    expect(game.health).toBe(0);
    expect(game.finished).toBe(true);
    expect(game.counts.countMiss).toBe(10);
  });

  it('still fails with SD on a miss and PF on a 100, whatever the record', () => {
    for (const recorded of [false, true]) {
      const sd = makeGame({ hitObjects: TEN }, { rules: stable(recorded, ['SD']) });
      // The first miss fails, long before the last frame.
      const events = idle(sd, 1500);
      expect(ofType(events, 'failed')).toEqual([{ type: 'failed', time: 1500 }]);
      const failedAt = events.findIndex((event) => event.type === 'failed');
      expect(judgements(events.slice(0, failedAt))).toMatchObject([{ objectIndex: 0, result: 0 }]);
      const pf = makeGame({ hitObjects: TEN }, { rules: stable(recorded, ['PF']) });
      // Circle 0 is hit 40 ms late: a 100.
      const hit = pf.applyFrame({ time: 1040, position: { x: 100, y: 100 }, keys: ['k1'] });
      expect(judgements(hit)[0]).toMatchObject({ objectIndex: 0, result: 100 });
      expect(ofType(hit, 'failed')).toHaveLength(1);
    }
  });
});

describe('the fail a stable replay records', () => {
  const replay = (
    health: number[],
    mods: string[] = [],
    client: 'stable' | 'lazer' = 'stable',
  ) => ({
    client,
    mods: applied(...mods),
    version: 20240101,
    timestamp: 0,
    lazer: null,
    lifeBar: health.map((value, i) => ({ time: i * 2000, health: value })),
  });

  it('is a fail when the life bar graph ends at 0', () => {
    expect(replayRulesOptions(replay([1, 0.5, 0]))).toMatchObject({ recordedFail: true });
    expect(replayRulesOptions(replay([1, 0, 0.3]))).toMatchObject({ recordedFail: false });
    // Any health left, however little, is no fail.
    expect(replayRulesOptions(replay([1, 0.01]))).toMatchObject({ recordedFail: false });
    // NF never fails, even when health ends at 0.
    expect(replayRulesOptions(replay([1, 0], ['NF']))).toMatchObject({ recordedFail: false });
  });

  it('is unknown without a graph, and for lazer replays', () => {
    expect(replayRulesOptions(replay([]))).not.toHaveProperty('recordedFail');
    expect(replayRulesOptions(replay([1, 0], [], 'lazer'))).not.toHaveProperty('recordedFail');
    expect(createRules(replayRulesOptions(replay([]))).recordedFail).toBeNull();
    expect(createRules(replayRulesOptions(replay([1, 0]))).recordedFail).toBe(true);
  });

  it('is not used by lazer rules', () => {
    expect(createRules({ client: 'lazer', recordedFail: true }).recordedFail).toBeNull();
  });
});
