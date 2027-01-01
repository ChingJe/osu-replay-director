import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { osuPathEntry } from '../../../test-support/osu-paths.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';

describe('the osu! folders named in osu-paths.json', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ord-osu-paths-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const linux = path.join(dir, 'linux-stable');
  const windows = path.join(dir, 'windows-stable');
  mkdirSync(path.join(linux, 'Songs'), { recursive: true });
  const file = path.join(dir, 'osu-paths.json');
  const parsed = { stable: linux, lazer: '/l', windows: { stable: windows, lazer: 'C:\\l' } };
  writeFileSync(file, JSON.stringify(parsed));

  it('picks the plain entry off Windows and the windows entry on it', () => {
    expect(osuPathEntry(parsed, 'stable', 'linux')).toBe(linux);
    expect(osuPathEntry(parsed, 'lazer', 'win32')).toBe('C:\\l');
    expect(osuPathEntry(parsed, 'stable', 'win32')).toBe(windows);
  });

  it('gives nothing for a missing or non-text entry', () => {
    expect(osuPathEntry({ stable: 3 }, 'stable', 'linux')).toBeUndefined();
    expect(osuPathEntry({ stable: 'x' }, 'stable', 'win32')).toBeUndefined();
    expect(osuPathEntry(null, 'lazer', 'linux')).toBeUndefined();
  });

  it('reads the Songs folder of the entry for the platform', () => {
    expect(stableBeatmapIndex(file, 'linux').size).toBe(0);
    // The windows entry names a folder that does not exist here, so reading it must fail.
    expect(() => stableBeatmapIndex(file, 'win32')).toThrow();
    expect(() => stableBeatmapIndex(path.join(dir, 'none.json'), 'linux')).toThrow();
  });

  it('walks a Songs folder once', () => {
    expect(stableBeatmapIndex(file, 'linux')).toBe(stableBeatmapIndex(file, 'linux'));
  });
});
