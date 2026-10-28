/**
 * Which lazer release recorded a play (`lazerRelease`), and the rules that
 * changed with a release: hit windows, Strict Tracking's tail and the mod
 * multipliers.
 */
import { describe, expect, it } from 'vitest';
import type { ProcessedDifficulty } from '../src/objects/types.ts';
import type { LazerScoreInfo } from '../src/replay/types.ts';
import { createRules } from '../src/rules/create.ts';
import { replayRulesOptions } from '../src/replay/rules-options.ts';
import type { RulesOptions } from '../src/rules/create.ts';
import {
  RELEASE_2025_710,
  RELEASE_2026_620,
  lazerRelease,
  releaseOfClientVersion,
} from '../src/rules/lazer/releases.ts';
import { ofType } from './game-helpers.ts';
import { frame, lazerGame, play, tap } from './lazer-helpers.ts';
import { applied } from './mods.ts';

/** .NET's `DateTime.MinValue` (0001-01-01) in milliseconds since 1970. */
const YEAR_ONE = -62_135_596_800_000;
/** OD 8.3: the 300 window is 30.2 ms exactly, 29.5 ms truncated. */
const OD = { overallDifficulty: 8.3 } as ProcessedDifficulty;

describe('lazerRelease', () => {
  it('reads the release day from a client version', () => {
    expect(releaseOfClientVersion('2025.710.0-lazer-windows')).toBe(Date.UTC(2025, 6, 10));
    expect(releaseOfClientVersion('2026.1015.1-tachyon-linux')).toBe(Date.UTC(2026, 9, 15));
    expect(releaseOfClientVersion('')).toBeNull();
    expect(releaseOfClientVersion('local-dev')).toBeNull();
    expect(releaseOfClientVersion('2025.1340.0')).toBeNull();
  });

  it('prefers the client version to the time of play', () => {
    expect(
      lazerRelease({ playedAt: Date.UTC(2026, 0, 1), clientVersion: '2025.605.0-lazer' }),
    ).toBe(Date.UTC(2025, 5, 5));
    expect(lazerRelease({ playedAt: Date.UTC(2026, 0, 1), clientVersion: '' })).toBe(
      Date.UTC(2026, 0, 1),
    );
  });

  it('knows nothing from a missing or implausible date', () => {
    expect(lazerRelease({})).toBeNull();
    expect(lazerRelease({ playedAt: 0 })).toBeNull();
    expect(lazerRelease({ playedAt: YEAR_ONE })).toBeNull();
    expect(lazerRelease({ playedAt: Date.UTC(2017, 11, 31) })).toBeNull();
  });

  it('falls back on the score version when nothing else tells', () => {
    // Before 30000016: before mid-2024.
    expect(lazerRelease({}, 30000013)!).toBeLessThan(RELEASE_2025_710);
    expect(lazerRelease({ playedAt: YEAR_ONE }, 30000015)!).toBeLessThan(RELEASE_2025_710);
    // 30000016: taken as before the rebalanced multipliers, after the truncated windows.
    const sixteen = lazerRelease({ playedAt: 0 }, 30000016)!;
    expect(sixteen).toBeLessThan(RELEASE_2026_620);
    expect(sixteen).toBeGreaterThanOrEqual(RELEASE_2025_710);
    // From 30000017 on, the current rules.
    expect(lazerRelease({}, 30000017)).toBeNull();
    expect(lazerRelease({}, 30000019)).toBeNull();
    // A date or a client version tells more.
    const playedAt = Date.UTC(2026, 8, 1);
    expect(lazerRelease({ playedAt }, 30000013)).toBe(playedAt);
    expect(lazerRelease({ clientVersion: '2026.620.0' }, 30000016)).toBe(RELEASE_2026_620);
    expect(lazerRelease({ playedAt: Number.NaN })).toBeNull();
  });
});

describe('replayRulesOptions', () => {
  const replay = (clientVersion?: string) => ({
    client: 'lazer' as const,
    mods: applied('HD'),
    version: 30000016,
    timestamp: Date.UTC(2025, 0, 1),
    lazer: clientVersion === undefined ? null : ({ clientVersion } as LazerScoreInfo),
    lifeBar: [],
  });

  it('passes on what tells the release, the client version included', () => {
    expect(replayRulesOptions(replay('2025.710.0-lazer-windows'))).toEqual({
      client: 'lazer',
      mods: applied('HD'),
      replayVersion: 30000016,
      playedAt: Date.UTC(2025, 0, 1),
      clientVersion: '2025.710.0-lazer-windows',
    });
    // An empty client version (as the server writes) tells nothing.
    expect(replayRulesOptions(replay(''))).not.toHaveProperty('clientVersion');
    expect(replayRulesOptions(replay())).not.toHaveProperty('clientVersion');
    // The client version decides over the date: truncated windows.
    expect(createRules(replayRulesOptions(replay('2025.710.0'))).hitWindows(OD).hit300).toBe(29.5);
  });
});

describe('rules that changed with a release', () => {
  const rules = (options: Omit<RulesOptions, 'client'>) =>
    createRules({ client: 'lazer', ...options });
  const hit300 = (options: Omit<RulesOptions, 'client'>) => rules(options).hitWindows(OD).hit300;

  /** The result of a Strict Tracking slider's tail, followed to the end with the key held. */
  const strictTail = (options: Omit<RulesOptions, 'client' | 'mods'>) => {
    // A slider from 1000 to 2000.
    const slider = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
    const frames = [];
    for (let time = 1000; time <= 2000; time += 16) {
      frames.push(frame(time, 100 + 0.28 * (time - 1000), 100, ['left']));
    }
    frames.push(frame(2016, 380, 100));
    const events = play(lazerGame(slider, applied('ST'), options), frames);
    return ofType(events, 'sliderPoint').find((event) => event.kind === 'tail')?.result;
  };

  it('take the current rules when the release is unknown', () => {
    for (const playedAt of [undefined, 0, YEAR_ONE]) {
      const options = playedAt === undefined ? {} : { playedAt };
      expect(hit300(options)).toBe(29.5);
      expect(strictTail(options)).toBe('sliderTailHit');
    }
    expect(strictTail({ playedAt: Date.UTC(2025, 6, 9) })).toBe(300);
    // An unknown date with a score version from before mid-2024: the tail of then.
    expect(strictTail({ playedAt: YEAR_ONE, replayVersion: 30000013 })).toBe(300);
  });

  it('follow the client version over the date', () => {
    const playedAt = Date.UTC(2026, 0, 1);
    expect(hit300({ playedAt })).toBe(29.5);
    expect(hit300({ playedAt, clientVersion: '2025.605.0-lazer' })).toBeCloseTo(30.2, 4);
    expect(hit300({ playedAt: Date.UTC(2025, 0, 1), clientVersion: '2025.710.0' })).toBe(29.5);
  });

  it('follow the score version when the date is unknown', () => {
    // Before 30000016: exact windows, Strict Tracking's tail judged like a circle.
    expect(hit300({ playedAt: YEAR_ONE, replayVersion: 30000013 })).toBeCloseTo(30.2, 4);
    // 30000016: truncated windows.
    expect(hit300({ playedAt: YEAR_ONE, replayVersion: 30000016 })).toBe(29.5);
    expect(hit300({ replayVersion: 30000019 })).toBe(29.5);
  });

  it('take the first multipliers for a score version before 30000017 of unknown date', () => {
    const circles = { hitObjects: ['100,100,1000,1,0', '300,100,1500,1,0'] };
    const score = (options: Omit<RulesOptions, 'client' | 'mods'>) => {
      const game = lazerGame(circles, applied('HD'), options);
      play(game, [...tap(1000, 100, 100), ...tap(1500, 300, 100)]);
      return game.score;
    };
    // HD: 1.06 in the first table, 1.04 rebalanced.
    expect(score({ replayVersion: 30000016 })).toBe(1_060_000);
    expect(score({ replayVersion: 30000013, playedAt: 0 })).toBe(1_060_000);
    expect(score({ replayVersion: 30000017 })).toBe(1_040_000);
    expect(score({})).toBe(1_040_000);
  });

  it('round the score once before release 2024.519.0, and before and after the multiplier since', () => {
    // NF halves the score (the first multipliers). The second circle is hit
    // 70 ms late, a 100 at OD 5: the score without mods is from 531,202.5 up
    // to 531,203. Rounded first, 531,203 halves to 265,601.5, which rounds
    // to the even 265,602; halved first, it rounds to 265,601.
    const circles = {
      od: 5,
      hitObjects: ['100,100,1000,1,0', '200,100,1500,1,0', '300,100,2000,1,0'],
    };
    const score = (options: Omit<RulesOptions, 'client' | 'mods'>) => {
      const game = lazerGame(circles, applied('NF'), options);
      play(game, [...tap(1000, 100, 100), ...tap(1570, 200, 100), ...tap(2000, 300, 100)]);
      return game.score;
    };
    expect(score({ playedAt: Date.UTC(2024, 4, 18) })).toBe(265_601);
    expect(score({ playedAt: Date.UTC(2024, 4, 19) })).toBe(265_602);
    expect(score({ clientVersion: '2024.412.1-lazer' })).toBe(265_601);
    expect(score({ clientVersion: '2024.519.0-lazer' })).toBe(265_602);
    // Unknown: the current rules.
    expect(score({})).toBe(265_602);
  });
});
