import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultVideoFolder } from '../src/files/video-folder.ts';

describe('defaultVideoFolder', () => {
  it('is osu-replay-director inside the Videos folder', () => {
    const source = { getPath: (name: string) => (name === 'videos' ? '/data/Videos' : '/home/u') };
    expect(defaultVideoFolder(source)).toBe(path.join('/data/Videos', 'osu-replay-director'));
  });

  it('falls back to Videos in the home folder when the system has none', () => {
    const source = {
      getPath(name: 'videos' | 'home'): string {
        if (name === 'videos') throw new Error('Failed to get videos path');
        return '/home/u';
      },
    };
    expect(defaultVideoFolder(source)).toBe(path.join('/home/u', 'Videos', 'osu-replay-director'));
  });

  it('takes the override as it is, made absolute', () => {
    const source = { getPath: () => '/never' };
    expect(defaultVideoFolder(source, '/tmp/out')).toBe(path.resolve('/tmp/out'));
  });

  it('ignores an empty override', () => {
    const source = { getPath: () => '/data' };
    expect(defaultVideoFolder(source, '')).toBe(path.join('/data', 'osu-replay-director'));
  });
});
