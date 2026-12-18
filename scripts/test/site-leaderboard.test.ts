/** The made-up leaderboard of the site pictures: no name a real osu! account can own. */
import { describe, expect, it } from 'vitest';
import {
  isPossibleOsuUsername,
  SITE_ID_FLOOR,
  SITE_LEADERBOARD_NAMES,
  siteBeatmap,
  siteLeaderboard,
} from '../../test-support/site-leaderboard.ts';

const FACTS = {
  md5: '0123456789abcdef0123456789abcdef',
  version: 'Hard',
  title: 'A Title',
  artist: 'An Artist',
  creator: 'A Mapper',
  objects: 400,
  maxCombo: 650,
  stars: 4,
};

describe('the names of the made-up leaderboard', () => {
  it('knows what a possible osu! username is', () => {
    expect(isPossibleOsuUsername('Some Player')).toBe(true);
    expect(isPossibleOsuUsername('a_b-[c]')).toBe(true);
    expect(isPossibleOsuUsername('sixteen chars!!!')).toBe(false);
    expect(isPossibleOsuUsername('has.a.dot')).toBe(false);
    expect(isPossibleOsuUsername('fifteen letters')).toBe(true);
    expect(isPossibleOsuUsername('sixteen letters!')).toBe(false);
    expect(isPossibleOsuUsername('x')).toBe(false);
  });

  it('are none of them possible osu! usernames', () => {
    for (const name of SITE_LEADERBOARD_NAMES) {
      expect(isPossibleOsuUsername(name), name).toBe(false);
    }
  });

  it('are all different and as many as the rows', () => {
    expect(new Set(SITE_LEADERBOARD_NAMES).size).toBe(SITE_LEADERBOARD_NAMES.length);
    expect(siteLeaderboard(FACTS, 0).scores).toHaveLength(SITE_LEADERBOARD_NAMES.length);
  });
});

describe('the made-up leaderboard rows', () => {
  const board = siteLeaderboard(FACTS, Date.UTC(2026, 11, 1));

  it('use the made-up names and carry no picture', () => {
    expect(board.scores.map((score) => score.user.username)).toEqual([...SITE_LEADERBOARD_NAMES]);
    expect(board.scores.every((score) => score.user.avatarUrl === null)).toBe(true);
  });

  it('descend, stay below a perfect play and hold no replay', () => {
    const totals = board.scores.map((score) => score.totalScore);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
    for (const score of board.scores) {
      expect(score.accuracy).toBeLessThan(1);
      expect(score.maxCombo).toBeLessThan(FACTS.maxCombo);
      expect(score.hasReplay).toBe(false);
      expect(score.legacyScoreId).toBeNull();
      const { great, ok, meh, miss } = score.statistics;
      expect(great + ok + meh + miss).toBe(FACTS.objects);
    }
  });

  it('carry different score ids above the floor of made-up ids', () => {
    const ids = board.scores.map((score) => score.scoreId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.min(...ids)).toBeGreaterThanOrEqual(SITE_ID_FLOOR);
    expect(Number.isSafeInteger(Math.max(...ids))).toBe(true);
  });

  it('give the user and the beatmap made-up ids too', () => {
    expect(board.beatmapId).toBeGreaterThanOrEqual(SITE_ID_FLOOR);
    for (const score of board.scores)
      expect(score.user.userId).toBeGreaterThanOrEqual(SITE_ID_FLOOR);
  });

  it('belong to the made-up record of the beatmap, which carries the real hash and combo', () => {
    const record = siteBeatmap(FACTS);
    expect(board.beatmapId).toBe(record.beatmapId);
    expect(record.md5).toBe(FACTS.md5);
    expect(record.maxCombo).toBe(FACTS.maxCombo);
    expect(record.status).toBe('ranked');
  });
});
