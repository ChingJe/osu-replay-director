/**
 * A lazer play that kept going after its fail, as multiplayer plays do:
 * `MultiplayerPlayer.PerformFail` only gives the score rank F and
 * `ApplyNewJudgementsWhenFailed` keeps counting the judgements that follow.
 */
import { describe, expect, it } from 'vitest';
import type { LazerScoreInfo, Replay } from '../src/replay/types.ts';
import { replayRulesOptions } from '../src/replay/rules-options.ts';
import type { GameEvent } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import { ofType } from './game-helpers.ts';
import { frame, lazerGame, tap } from './lazer-helpers.ts';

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

describe('the replay of a play that went on after it failed', () => {
  const replay = (
    rank: string,
    statistics: object,
    maximum: object,
  ): Parameters<typeof replayRulesOptions>[0] => {
    const lazer: Partial<LazerScoreInfo> = {
      rank,
      statistics: statistics as LazerScoreInfo['statistics'],
      maximumStatistics: maximum as LazerScoreInfo['maximumStatistics'],
      clientVersion: '2025.816.0-lazer',
    };
    return {
      client: 'lazer',
      mods: [],
      version: 30000016,
      timestamp: 0,
      lifeBar: [],
      lazer: lazer as LazerScoreInfo,
    } satisfies Pick<Replay, 'client' | 'mods' | 'version' | 'timestamp' | 'lazer' | 'lifeBar'>;
  };
  // Results other than the four of the accuracy (ticks, tails) do not count.
  const maximum = { great: 100, large_tick_hit: 20, ignore_hit: 30 };

  it('did not stop at its fail when it has rank F and a result for every object', () => {
    const everyObject = { great: 70, ok: 20, meh: 4, miss: 6, large_tick_miss: 3 };
    expect(replayRulesOptions(replay('F', everyObject, maximum))).toMatchObject({
      continuesAfterFail: true,
    });
  });

  it('stopped at its fail when results are missing', () => {
    const stopped = { great: 70, ok: 20, meh: 4, miss: 5 };
    expect(replayRulesOptions(replay('F', stopped, maximum))).not.toHaveProperty(
      'continuesAfterFail',
    );
  });

  it('is judged by health without rank F, or without a count of what could be judged', () => {
    const everyObject = { great: 100 };
    expect(replayRulesOptions(replay('S', everyObject, maximum))).not.toHaveProperty(
      'recordedFail',
    );
    expect(replayRulesOptions(replay('F', {}, {}))).not.toHaveProperty('continuesAfterFail');
  });
});
