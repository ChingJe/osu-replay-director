/**
 * A lazer play that kept going after its fail, as multiplayer plays do:
 * `MultiplayerPlayer.PerformFail` only gives the score rank F and
 * `ApplyNewJudgementsWhenFailed` keeps counting the judgements that follow.
 */
import { describe, expect, it } from 'vitest';
import type { LazerScoreInfo, Replay } from '../src/replay/types.ts';
import { replayContinuesAfterFail, replayRulesOptions } from '../src/replay/rules-options.ts';
import type { GameEvent } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import { ofType } from './game-helpers.ts';
import { frame, lazerGame, tap } from './lazer-helpers.ts';
import { applied } from './mods.ts';
import type { AppliedMod } from '../src/mods.ts';

/** Fifteen circles 500 ms apart, which a player who clicks nothing fails on. */
const MAP = {
  hp: 10,
  hitObjects: Array.from({ length: 15 }, (_v, i) => `${100 + i * 10},100,${1000 + i * 500},1,0`),
};

/** Plays `MAP` without a click, a frame after every circle; the game and its events. */
function missEverything(continuesAfterFail?: boolean) {
  const game = lazerGame(MAP, [], continuesAfterFail === undefined ? {} : { continuesAfterFail });
  const events: GameEvent[] = [];
  for (let time = 1200; time <= 9000; time += 500) {
    events.push(...game.applyFrame(frame(time, 0, 0)));
  }
  return { game, events };
}

describe('a lazer play that goes on after it fails', () => {
  it('stops at the fail unless the replay says it went on', () => {
    const { game, events } = missEverything();
    expect(game.failed).toBe(true);
    expect(game.counts.countMiss).toBeLessThan(15);
    expect(ofType(events, 'failed')).toHaveLength(1);
    expect(ofType(events, 'markedFailed')).toHaveLength(0);
  });

  it('judges every object, and is marked failed once where health runs out', () => {
    const { game, events } = missEverything(true);
    expect(game.failed).toBe(false);
    expect(game.counts.countMiss).toBe(15);
    // Health still ran out; it just did not end the play.
    expect(game.health).toBe(0);
    expect(ofType(events, 'failed')).toHaveLength(0);
    const marked = ofType(events, 'markedFailed');
    expect(marked).toHaveLength(1);
    // Where the stopped play fails, and before the last of the objects.
    const stoppedAt = ofType(missEverything().events, 'failed')[0]!.time;
    expect(marked[0]!.time).toBe(stoppedAt);
    expect(marked[0]!.time).toBeLessThan(8500);
    // The misses after it are judged, and the play completes.
    expect(events.filter((e) => e.type === 'judgement' && e.time > stoppedAt)).not.toHaveLength(0);
    expect(game.finished).toBe(true);
  });

  it('keeps the health bar where it ran out, whatever is hit after', () => {
    const game = lazerGame(MAP, [], { continuesAfterFail: true });
    let marked = false;
    let time = 1200;
    // Miss until health runs out, then hit every circle that is left.
    for (; !marked && time <= 9000; time += 500) {
      marked = ofType(game.applyFrame(frame(time, 0, 0)), 'markedFailed').length > 0;
    }
    expect(marked).toBe(true);
    for (let at = 1000 + 500 * Math.ceil((time - 1000) / 500); at < 8100; at += 500) {
      const x = 100 + ((at - 1000) / 500) * 10;
      // An idle frame first settles whatever is due before the tap.
      game.applyFrame(frame(at - 100, 0, 0));
      for (const step of tap(at, x, 100)) game.applyFrame(step);
    }
    expect(game.counts.count300).toBeGreaterThan(0);
    expect(game.health).toBe(0);
    expect(game.failed).toBe(false);
  });

  it('is a lazer option: a fail ends the play unless it is given', () => {
    expect(createRules({ client: 'lazer' }).failEndsPlay).toBe(true);
    expect(createRules({ client: 'lazer', continuesAfterFail: true }).failEndsPlay).toBe(false);
    expect(createRules({ client: 'stable', continuesAfterFail: true }).failEndsPlay).toBe(true);
  });
});

/** Circles 1,000 ms apart along y = 100, `count` of them. */
const spaced = (count: number, hp = 10) => ({
  hp,
  hitObjects: Array.from(
    { length: count },
    (_v, i) => `${100 + i * 10},100,${1000 + i * 1000},1,0`,
  ),
});

/**
 * Plays circles `0..count` of `spaced`: those in `hit` are tapped on time, the others missed.
 * Returns the game, the events, and the health after each frame as [time, health].
 */
function playSpaced(
  count: number,
  hit: (index: number) => boolean,
  mods: readonly AppliedMod[],
  continuesAfterFail = true,
) {
  const game = lazerGame(spaced(count), mods, { continuesAfterFail });
  const events: GameEvent[] = [];
  const health: [number, number][] = [];
  const apply = (step: ReturnType<typeof frame>) => {
    events.push(...game.applyFrame(step));
    health.push([step.time, game.health]);
  };
  for (let i = 0; i < count; i++) {
    const at = 1000 + i * 1000;
    // An idle frame first settles whatever is due before this circle.
    apply(frame(at - 300, 0, 0));
    if (hit(i)) for (const step of tap(at, 100 + i * 10, 100)) apply(step);
    else apply(frame(at + 200, 0, 0));
  }
  apply(frame(1000 + count * 1000 + 500, 0, 0));
  return { game, events, health };
}

describe('a lazer play that fails by a mod and goes on', () => {
  // Thirty circles: Sudden Death fails on the fourth, with health well above 0.
  const failsAtFourth = (index: number) => index !== 3;

  it('is marked failed by Sudden Death or Perfect on the first miss, with health left', () => {
    for (const mods of [applied('SD'), applied('PF')]) {
      const { game, events, health } = playSpaced(30, failsAtFourth, mods);
      const marked = ofType(events, 'markedFailed');
      expect(marked).toHaveLength(1);
      expect(game.failed).toBe(false);
      expect(game.grade).toBe('F');
      const atMark = health.find(([time]) => time >= marked[0]!.time)![1];
      expect(atMark).toBeGreaterThan(0.5);
    }
  });

  it('lets health drain to 0 after the mark, and no hit raises it again', () => {
    const { health, events } = playSpaced(30, failsAtFourth, applied('SD'));
    const markedAt = ofType(events, 'markedFailed')[0]!.time;
    const after = health.filter(([time]) => time > markedAt).map(([, value]) => value);
    // Thirty hits and misses later, health only ever went down, ending empty.
    expect(after.length).toBeGreaterThan(20);
    for (let i = 1; i < after.length; i++) expect(after[i]!).toBeLessThanOrEqual(after[i - 1]!);
    expect(after[0]!).toBeGreaterThan(after.at(-1)!);
    expect(after.at(-1)).toBe(0);
  });

  it('is marked at the judgement that fails it, before the ones after it', () => {
    const { events } = playSpaced(8, failsAtFourth, applied('SD'));
    const order = events.filter((e) => e.type === 'judgement' || e.type === 'markedFailed');
    const markedIndex = order.findIndex((e) => e.type === 'markedFailed');
    // Circles 0..3 judged (the fourth is the miss), then the mark, then the other four.
    expect(
      order.slice(0, markedIndex).map((e) => (e as { objectIndex: number }).objectIndex),
    ).toEqual([0, 1, 2, 3]);
    expect((order[markedIndex - 1] as { result: number }).result).toBe(0);
    expect(order.slice(markedIndex + 1)).toHaveLength(4);
  });
});

describe('a lazer play that fails on its last judgement', () => {
  // Three circles, the last of them missed under Sudden Death.
  const lastMissed = (index: number) => index < 2;

  it('is marked failed, then completes', () => {
    const { game, events } = playSpaced(3, lastMissed, applied('SD'));
    const types = events.map((e) => e.type);
    expect(types.filter((type) => type === 'markedFailed')).toHaveLength(1);
    // The mark follows the judgement that causes it, and the end follows the mark.
    const last = types.lastIndexOf('judgement');
    expect(types.indexOf('markedFailed')).toBeGreaterThan(last);
    expect(types.indexOf('completed')).toBeGreaterThan(types.indexOf('markedFailed'));
    expect(game.finished).toBe(true);
    expect(game.failed).toBe(false);
    expect(game.grade).toBe('F');
  });

  it('judges what a play that stops there judges; only the stop is not shown', () => {
    // A single-player play that failed on its last judgement has the header of one that went on,
    // and is taken as one: the same judgements, score and grade, without the failure's stop.
    const went = playSpaced(3, lastMissed, applied('SD'), true);
    const stopped = playSpaced(3, lastMissed, applied('SD'), false);
    expect(went.game.statistics).toEqual(stopped.game.statistics);
    expect(went.game.score).toBe(stopped.game.score);
    expect(went.game.grade).toBe(stopped.game.grade);
    expect(stopped.game.failed).toBe(true);
    expect(ofType(stopped.events, 'failed')).toHaveLength(1);
    expect(went.game.failed).toBe(false);
    expect(ofType(went.events, 'failed')).toHaveLength(0);
  });
});

describe('a lazer play with extra lives that fails and goes on', () => {
  const easy = (retries: number): AppliedMod[] => [{ acronym: 'EZ', settings: { retries } }];
  const missAll = () => false;

  it('is marked only by the fail that uses no life', () => {
    const lives = playSpaced(30, missAll, easy(1));
    const none = playSpaced(30, missAll, easy(0));
    const withLife = ofType(lives.events, 'markedFailed');
    expect(withLife).toHaveLength(1);
    // The first time the bar emptied, the life refilled it and nothing was marked.
    expect(withLife[0]!.time).toBeGreaterThan(ofType(none.events, 'markedFailed')[0]!.time);
    const refilled = lives.health.some(([time, value], i) => {
      const before = lives.health[i - 1];
      return time < withLife[0]!.time && before !== undefined && value > before[1] + 0.5;
    });
    expect(refilled).toBe(true);
  });
});

describe('a game marked failed', () => {
  it('has the grade F and says so in its snapshot, whether or not the play stopped', () => {
    for (const continues of [true, false]) {
      const { game } = playSpaced(8, (index) => index !== 3, applied('SD'), continues);
      expect(game.markedFailed).toBe(true);
      expect(game.grade).toBe('F');
      expect(game.snapshot()).toMatchObject({ markedFailed: true, grade: 'F', failed: !continues });
    }
  });

  it('has its own grade while the play has not failed', () => {
    const { game } = playSpaced(8, () => true, applied('SD'));
    expect(game.markedFailed).toBe(false);
    expect(game.grade).not.toBe('F');
    expect(game.snapshot().markedFailed).toBe(false);
  });
});

describe('the replay of a play that went on after it failed', () => {
  const replay = (
    rank: string | null,
    statistics: object,
    maximum: object,
    mods: AppliedMod[] = [],
  ): Parameters<typeof replayRulesOptions>[0] => {
    const lazer: Partial<LazerScoreInfo> = {
      rank,
      statistics: statistics as LazerScoreInfo['statistics'],
      maximumStatistics: maximum as LazerScoreInfo['maximumStatistics'],
      clientVersion: '2025.816.0-lazer',
    };
    return {
      client: 'lazer',
      mods,
      version: 30000016,
      timestamp: 0,
      lifeBar: [],
      lazer: lazer as LazerScoreInfo,
    } satisfies Pick<Replay, 'client' | 'mods' | 'version' | 'timestamp' | 'lazer' | 'lifeBar'>;
  };
  // Results other than the four of the accuracy (ticks, tails) do not count.
  const maximum = { great: 100, large_tick_hit: 20, ignore_hit: 30 };
  const everyObject = { great: 70, ok: 20, meh: 4, miss: 6, large_tick_miss: 3 };
  const goesOn = (options: ReturnType<typeof replayRulesOptions>) =>
    options.continuesAfterFail === true;

  it('did not stop at its fail when it has rank F and a result for every object', () => {
    expect(goesOn(replayRulesOptions(replay('F', everyObject, maximum)))).toBe(true);
  });

  it('does not depend on the mods', () => {
    for (const mods of [applied('EZ'), applied('NF'), applied('SD'), applied('PF')]) {
      expect(goesOn(replayRulesOptions(replay('F', everyObject, maximum, mods)))).toBe(true);
    }
  });

  it('stopped at its fail when results are missing', () => {
    const stopped = { great: 70, ok: 20, meh: 4, miss: 5 };
    expect(goesOn(replayRulesOptions(replay('F', stopped, maximum)))).toBe(false);
  });

  it('is judged by health without rank F', () => {
    for (const rank of ['S', 'A', 'X', null]) {
      expect(goesOn(replayRulesOptions(replay(rank, everyObject, maximum)))).toBe(false);
    }
  });

  it('is judged by health when the counts do not equal what could be judged', () => {
    // More results than objects, against a smaller or an empty count of what could be judged.
    expect(goesOn(replayRulesOptions(replay('F', { great: 101 }, maximum)))).toBe(false);
    expect(goesOn(replayRulesOptions(replay('F', everyObject, { great: 50 })))).toBe(false);
    expect(goesOn(replayRulesOptions(replay('F', everyObject, {})))).toBe(false);
    expect(goesOn(replayRulesOptions(replay('F', {}, {})))).toBe(false);
  });

  it('is judged by health without the score information of a lazer file', () => {
    const noInfo = { ...replay('F', everyObject, maximum), lazer: null };
    expect(goesOn(replayRulesOptions(noInfo))).toBe(false);
    // A stable replay, which has none, and which Auto's has neither.
    expect(goesOn(replayRulesOptions({ ...noInfo, client: 'stable' }))).toBe(false);
    expect(replayContinuesAfterFail({ client: 'stable', lazer: null })).toBe(false);
  });
});
