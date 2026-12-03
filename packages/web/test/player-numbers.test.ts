/** How the numbers of the player values are typed and shown in the inspector's fields. */
import { describe, expect, it } from 'vitest';
import { PLAYER_LIMITS } from '@ord/core';
import { NUMBER_KINDS } from '../src/ui/player-numbers.ts';

const kind = (field: keyof typeof NUMBER_KINDS) => NUMBER_KINDS[field]!;

describe('a rank or a place', () => {
  it('is a whole number, typed with a # or separators, within its limits', () => {
    expect(kind('globalRank').parse('1834')).toBe(1834);
    expect(kind('globalRank').parse('#1,834')).toBe(1834);
    expect(kind('globalRank').parse(` ${PLAYER_LIMITS.rank.max} `)).toBe(PLAYER_LIMITS.rank.max);
    expect(kind('globalRank').parse('0')).toBeUndefined();
    expect(kind('globalRank').parse(String(PLAYER_LIMITS.rank.max + 1))).toBeUndefined();
    expect(kind('globalRank').parse('12.5')).toBeUndefined();
    expect(kind('globalRank').parse('abc')).toBeUndefined();
    expect(kind('place').parse(String(PLAYER_LIMITS.place.max + 1))).toBeUndefined();
  });

  it('is none when typed as none', () => {
    for (const raw of ['none', 'None', '-', '—']) {
      expect(kind('countryRank').parse(raw), raw).toBeNull();
      expect(kind('place').parse(raw), raw).toBeNull();
    }
  });

  it('is never none for a count', () => {
    expect(kind('playCount').parse('none')).toBeUndefined();
    expect(kind('playTime').parse('-')).toBeUndefined();
    expect(kind('playCount').parse('0')).toBe(0);
  });
});

describe('the accuracy', () => {
  it('is typed in percent and stored as a share, with no float noise', () => {
    expect(kind('accuracy').parse('98.71')).toBe(0.9871);
    expect(kind('accuracy').parse('98.71%')).toBe(0.9871);
    expect(kind('accuracy').parse('100')).toBe(1);
    expect(kind('accuracy').parse('0')).toBe(0);
    expect(kind('accuracy').parse('100.01')).toBeUndefined();
    expect(kind('accuracy').parse('-1')).toBeUndefined();
    // 99.99 / 100 is 0.9999000000000001 in floating point.
    expect(kind('accuracy').parse('99.99')).toBe(0.9999);
  });

  it('is shown in percent to at most two decimals', () => {
    expect(kind('accuracy').format(0.9871)).toBe('98.71');
    expect(kind('accuracy').format(1)).toBe('100');
    expect(kind('accuracy').format(0.98714)).toBe('98.71');
  });
});

describe('a profile figure', () => {
  it('takes a decimal within its limits', () => {
    expect(kind('pp').parse('7412.5')).toBe(7412.5);
    expect(kind('pp').parse(String(PLAYER_LIMITS.pp.max))).toBe(PLAYER_LIMITS.pp.max);
    expect(kind('pp').parse(String(PLAYER_LIMITS.pp.max + 1))).toBeUndefined();
    expect(kind('level').parse('101.4')).toBe(101.4);
    expect(kind('level').parse('')).toBeUndefined();
  });
});
