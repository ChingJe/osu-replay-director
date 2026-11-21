import { describe, expect, it } from 'vitest';
import {
  compareReleaseVersions,
  formatReleaseVersion,
  parseReleaseVersion,
} from '../src/settings/release-version.ts';

const order = (a: string, b: string): number => {
  const left = parseReleaseVersion(a);
  const right = parseReleaseVersion(b);
  if (left === null || right === null) throw new Error('not a version');
  return compareReleaseVersions(left, right);
};

describe('parseReleaseVersion', () => {
  it('reads tags with or without a leading v, prereleases and build metadata', () => {
    expect(parseReleaseVersion('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] });
    expect(parseReleaseVersion('0.10.0-beta.2+build.5')).toEqual({
      major: 0,
      minor: 10,
      patch: 0,
      prerelease: ['beta', '2'],
    });
  });

  it('refuses what is not a version', () => {
    for (const text of [
      '',
      'latest',
      '1.2',
      '1.2.3.4',
      '01.2.3',
      'v1.2.x',
      '1.2.3-',
      '1.2.3-a..b',
    ]) {
      expect(parseReleaseVersion(text), text).toBeNull();
    }
    expect(parseReleaseVersion('99999999999999999999.0.0')).toBeNull();
  });

  it('formats without the v and the build metadata', () => {
    const parsed = parseReleaseVersion('v1.2.3-rc.1+x') as NonNullable<
      ReturnType<typeof parseReleaseVersion>
    >;
    expect(formatReleaseVersion(parsed)).toBe('1.2.3-rc.1');
  });
});

describe('compareReleaseVersions', () => {
  it('compares the numbers as numbers, not as text', () => {
    expect(order('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(order('1.0.0', '1.0.0')).toBe(0);
    expect(order('0.1.0', '0.1.1')).toBeLessThan(0);
    expect(order('2.0.0', '1.99.99')).toBeGreaterThan(0);
  });

  it('puts a prerelease below its final release and orders prereleases by the semver rules', () => {
    // The example chain of the semver specification.
    const chain = [
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
    ];
    for (let i = 1; i < chain.length; i++) {
      expect(order(chain[i - 1] as string, chain[i] as string), chain[i]).toBeLessThan(0);
      expect(order(chain[i] as string, chain[i - 1] as string)).toBeGreaterThan(0);
    }
  });

  it('ignores build metadata', () => {
    expect(order('1.0.0+a', '1.0.0+b')).toBe(0);
  });
});
