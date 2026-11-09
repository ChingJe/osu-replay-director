import { describe, expect, it } from 'vitest';
import { parseScoreLink } from '../src/osu-api/score-link.ts';

describe('parseScoreLink', () => {
  it('reads score links and old stable score links', () => {
    expect(parseScoreLink('https://osu.ppy.sh/scores/123456')).toEqual({
      kind: 'score',
      id: 123456,
    });
    expect(parseScoreLink('https://osu.ppy.sh/scores/osu/987')).toEqual({
      kind: 'legacy',
      id: 987,
    });
  });

  it('accepts the variations people paste', () => {
    for (const text of [
      '  https://osu.ppy.sh/scores/42  ',
      'http://osu.ppy.sh/scores/42',
      'osu.ppy.sh/scores/42',
      'https://www.osu.ppy.sh/scores/42',
      'https://osu.ppy.sh/scores/42/',
      'https://osu.ppy.sh/scores/42?mode=osu',
      'https://osu.ppy.sh/scores/42/?a=1&b=2',
      'https://osu.ppy.sh/scores/42#top',
      'HTTPS://OSU.PPY.SH/scores/42',
      '\nhttps://osu.ppy.sh/scores/42\t',
    ]) {
      expect(parseScoreLink(text), text).toEqual({ kind: 'score', id: 42 });
    }
    expect(parseScoreLink('osu.ppy.sh/scores/osu/7/?x')).toEqual({ kind: 'legacy', id: 7 });
  });

  it('refuses anything else', () => {
    for (const text of [
      '',
      '42',
      'https://osu.ppy.sh/scores/',
      'https://osu.ppy.sh/scores/0',
      'https://osu.ppy.sh/scores/-1',
      'https://osu.ppy.sh/scores/1.5',
      'https://osu.ppy.sh/scores/12a',
      'https://osu.ppy.sh/scores/taiko/42',
      'https://osu.ppy.sh/scores/fruits/42',
      'https://osu.ppy.sh/beatmaps/42',
      'https://osu.ppy.sh/b/42',
      'https://osu.ppy.sh/users/42',
      'https://evil.example/osu.ppy.sh/scores/42',
      'https://osu.ppy.sh.evil.example/scores/42',
      'https://notosu.ppy.sh/scores/42',
      'ftp://osu.ppy.sh/scores/42',
      'https://osu.ppy.sh/scores/42 https://osu.ppy.sh/scores/43',
      'https://osu.ppy.sh/scores/99999999999999999',
      'https://osu.ppy.sh/scores/9007199254740992',
    ]) {
      expect(parseScoreLink(text), text).toBeNull();
    }
  });

  it('keeps the largest safe id', () => {
    expect(parseScoreLink('https://osu.ppy.sh/scores/9007199254740991')).toEqual({
      kind: 'score',
      id: Number.MAX_SAFE_INTEGER,
    });
  });
});
