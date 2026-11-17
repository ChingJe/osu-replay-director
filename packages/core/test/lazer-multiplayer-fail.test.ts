/**
 * A lazer play that kept going after its fail, as multiplayer plays do:
 * `MultiplayerPlayer.PerformFail` only gives the score rank F and
 * `ApplyNewJudgementsWhenFailed` keeps counting the judgements that follow.
 */
import { describe, expect, it } from 'vitest';
import type { LazerScoreInfo, Replay } from '../src/replay/types.ts';
import { replayRulesOptions } from '../src/replay/rules-options.ts';
import { createRules } from '../src/rules/create.ts';
import { frame, lazerGame } from './lazer-helpers.ts';

/** Fifteen circles 500 ms apart, which a player who clicks nothing fails on. */
const MAP = {
  hp: 10,
  hitObjects: Array.from({ length: 15 }, (_v, i) => `${100 + i * 10},100,${1000 + i * 500},1,0`),
};

/** Plays `MAP` without a click, a frame after every circle; the game. */
function missEverything(recordedFail?: false) {
  const game = lazerGame(MAP, [], recordedFail === undefined ? {} : { recordedFail });
  for (let time = 1200; time <= 9000; time += 500) game.applyFrame(frame(time, 0, 0));
  return game;
}

describe('a lazer play that goes on after it fails', () => {
  it('stops at the fail when the replay does not say it went on', () => {
    const game = missEverything();
    expect(game.failed).toBe(true);
    expect(game.counts.countMiss).toBeLessThan(15);
  });

  it('judges every object, and does not fail, when the replay says it went on', () => {
    const game = missEverything(false);
    expect(game.failed).toBe(false);
    expect(game.counts.countMiss).toBe(15);
    // Health still ran out; it just did not end the play.
    expect(game.health).toBe(0);
  });

  it('is only given to lazer: stable’s false means the replay did not fail', () => {
    expect(createRules({ client: 'lazer', recordedFail: false }).recordedFail).toBe(false);
    expect(createRules({ client: 'lazer' }).recordedFail).toBeNull();
    // True means nothing for lazer: its health decides.
    expect(createRules({ client: 'lazer', recordedFail: true }).recordedFail).toBeNull();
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
      recordedFail: false,
    });
  });

  it('stopped at its fail when results are missing', () => {
    const stopped = { great: 70, ok: 20, meh: 4, miss: 5 };
    expect(replayRulesOptions(replay('F', stopped, maximum))).not.toHaveProperty('recordedFail');
  });

  it('is judged by health without rank F, or without a count of what could be judged', () => {
    const everyObject = { great: 100 };
    expect(replayRulesOptions(replay('S', everyObject, maximum))).not.toHaveProperty(
      'recordedFail',
    );
    expect(replayRulesOptions(replay('F', {}, {}))).not.toHaveProperty('recordedFail');
  });
});
