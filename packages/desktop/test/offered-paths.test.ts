import { describe, expect, it } from 'vitest';
import { OrdError } from '@ord/server';
import {
  OFFER_TOKEN,
  createOfferedPaths,
  isLocalPath,
  isOfferToken,
} from '../src/validate/offered-paths.ts';

const absolute = process.platform === 'win32' ? 'C:\\Users\\me\\a.osz' : '/home/me/a.osz';

describe('offered paths', () => {
  it('names each offered path by a new random token', () => {
    const offered = createOfferedPaths(4, 'Gone.');
    const first = offered.offer(absolute);
    const second = offered.offer(absolute);
    expect(first).toMatch(OFFER_TOKEN);
    expect(second).toMatch(OFFER_TOKEN);
    expect(first).not.toBe(second);
    expect(offered.path(first)).toBe(absolute);
    expect(offered.path(second)).toBe(absolute);
  });

  it('fails with NOT_FOUND for a token it never gave', () => {
    const offered = createOfferedPaths(4, 'Choose it again.');
    offered.offer(absolute);
    for (const token of ['f'.repeat(32), '', absolute]) {
      expect(() => offered.path(token)).toThrow(OrdError);
      try {
        offered.path(token);
      } catch (error) {
        expect(error).toMatchObject({ code: 'NOT_FOUND', message: 'Choose it again.' });
      }
    }
  });

  it('keeps no more than its capacity, forgetting the oldest first', () => {
    const offered = createOfferedPaths(3, 'Gone.');
    const tokens = ['/a', '/b', '/c', '/d'].map((file) => offered.offer(file));
    expect(() => offered.path(tokens[0]!)).toThrow(/Gone/);
    expect(tokens.slice(1).map((token) => offered.path(token))).toEqual(['/b', '/c', '/d']);
    offered.offer('/e');
    expect(() => offered.path(tokens[1]!)).toThrow(/Gone/);
    expect(offered.path(tokens[3]!)).toBe('/d');
  });

  it('keeps the stores apart', () => {
    const files = createOfferedPaths(4, 'Gone.');
    const folders = createOfferedPaths(4, 'Gone.');
    const token = files.offer(absolute);
    expect(() => folders.path(token)).toThrow(/Gone/);
  });
});

describe('isOfferToken', () => {
  it('takes 32 lower-case hex digits only', () => {
    expect(isOfferToken('0123456789abcdef'.repeat(2))).toBe(true);
    for (const value of ['A'.repeat(32), 'a'.repeat(31), 'a'.repeat(33), 'g'.repeat(32), 1, null]) {
      expect(isOfferToken(value), String(value)).toBe(false);
    }
  });
});

describe('isLocalPath', () => {
  it('takes absolute paths on this computer', () => {
    expect(isLocalPath(absolute)).toBe(true);
  });

  it('refuses relative paths, network shares, NUL and what is not a path', () => {
    for (const value of [
      'a.osz',
      './a.osz',
      '../a.osz',
      '\\\\host\\share\\a.osz',
      '//host/share/a.osz',
      '\\\\?\\UNC\\host\\share\\a.osz',
      '\\\\.\\pipe\\x',
      `${absolute}\0.osz`,
      '',
      'x'.repeat(40_000),
      1,
      null,
      ['/a'],
    ]) {
      expect(isLocalPath(value), JSON.stringify(value)).toBe(false);
    }
  });
});
