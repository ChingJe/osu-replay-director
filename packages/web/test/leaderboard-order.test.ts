/**
 * What the leaderboards draw with and rank by in the application: a leaderboard stored without an
 * order is drawn by score and a new one by pp, and a board that has no pp (a map that is not
 * ranked) is by score whatever was asked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, defaultOptions } from '@ord/core';
import type { OsuScore } from '@ord/core';
import { DEFAULT_LEADERBOARD_QUERY, leaderboardSource } from '../src/playback/online-play.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';

afterEach(() => vi.restoreAllMocks());

const score = (
  user: number,
  pp: number | null,
  total: number | undefined = 1000,
  legacy: number | null = null,
): OsuScore =>
  ({
    user: { userId: user, username: `Player ${user}`, countryCode: null, avatarUrl: null },
    mods: [],
    pp,
    totalScore: total,
    legacyTotalScore: legacy,
  }) as unknown as OsuScore;

/** A lazer play whose pp is known. */
const KNOWN = { client: 'lazer', hasPp: true } as const;

describe('the board the widgets draw', () => {
  it('is ranked by pp when nothing says otherwise', () => {
    expect(DEFAULT_LEADERBOARD_QUERY.order).toBe('pp');
  });

  it('is by score when pp is asked for and no score has any, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(leaderboardSource([score(1, null), score(2, null)], 'pp', KNOWN)?.order).toBe('score');
    expect(leaderboardSource([score(1, null), score(2, 40)], 'pp', KNOWN)?.order).toBe('pp');
    expect(warn).not.toHaveBeenCalled();
    // Without a total it cannot rank by score: by pp, as before, with a warning.
    expect(leaderboardSource([score(1, 10, Number.NaN)], 'score', KNOWN)?.order).toBe('pp');
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('how many of the scores the board lists', () => {
  it('is 100 when nothing says otherwise, and is carried to the widgets as asked', () => {
    expect(DEFAULT_LEADERBOARD_QUERY.size).toBe(100);
    const scores = [score(1, 10, 500)];
    expect(leaderboardSource(scores, 'pp', KNOWN)?.size).toBe(100);
    expect(leaderboardSource(scores, 'pp', KNOWN, '', [], 50)?.size).toBe(50);
  });
});

describe('the board of a play whose own pp is unknown', () => {
  const scores = [score(1, 10, 500), score(2, 40, 900)];

  it('is by score, and says so, whatever pp was asked for', () => {
    expect(leaderboardSource(scores, 'pp', { client: 'lazer', hasPp: true })?.order).toBe('pp');
    expect(leaderboardSource(scores, 'pp', { client: 'lazer', hasPp: false })?.order).toBe('score');
    expect(leaderboardSource(scores, 'score', { client: 'lazer', hasPp: false })?.order).toBe(
      'score',
    );
  });

  it('stays by pp when the scores have no total the play can be ranked by', () => {
    // A stable play is ranked by stable's score, which scores set in lazer lack.
    const lazerOnly = [score(1, null, 500), score(2, null, 900)];
    expect(leaderboardSource(lazerOnly, 'pp', { client: 'stable', hasPp: true })?.order).toBe('pp');
    expect(leaderboardSource(lazerOnly, 'pp', { client: 'stable', hasPp: false })?.order).toBe(
      'pp',
    );
    const withStable = [...lazerOnly, score(3, null, 100, 700)];
    expect(leaderboardSource(withStable, 'pp', { client: 'stable', hasPp: true })?.order).toBe(
      'score',
    );
  });
});

describe('a leaderboard element as the renderer draws it', () => {
  const styles = ['arc', 'block', 'hairline', 'arcade', 'classic', 'avatar', 'compact', 'card'];

  it.each(styles)('ranks by pp when new, as stored, and by score without an order: %s', (name) => {
    const styleId = `builtin:leaderboard.${name}`;
    const defaults = defaultOptions(BUILTIN_STYLES.get(styleId)!.options);
    const order = (options: Record<string, unknown>) => {
      const resolved = resolveHudStyle({ type: 'leaderboard', styleId, options } as never);
      return 'options' in resolved ? resolved.options.order : undefined;
    };
    expect(order(defaults)).toBe('pp');
    expect(order({ ...defaults, order: 'score' })).toBe('score');
    const { order: _order, ...without } = defaults;
    expect(order(without)).toBe('score');
  });
});
