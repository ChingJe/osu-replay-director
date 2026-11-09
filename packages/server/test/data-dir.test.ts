import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveCacheDir } from '../src/data-dir.ts';
import { dataPaths, resolveDataDir } from '../src/index.ts';

describe('resolveDataDir', () => {
  it('uses LOCALAPPDATA on Windows', () => {
    expect(
      resolveDataDir({
        platform: 'win32',
        env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
        homedir: 'C:\\Users\\me',
      }),
    ).toBe('C:\\Users\\me\\AppData\\Local\\osu-replay-director\\library');
  });

  it('falls back to the home folder on Windows without LOCALAPPDATA', () => {
    expect(resolveDataDir({ platform: 'win32', env: {}, homedir: 'C:\\Users\\me' })).toBe(
      'C:\\Users\\me\\AppData\\Local\\osu-replay-director\\library',
    );
  });

  it('ignores a relative LOCALAPPDATA on Windows', () => {
    expect(
      resolveDataDir({
        platform: 'win32',
        env: { LOCALAPPDATA: 'AppData\\Local' },
        homedir: 'C:\\Users\\me',
      }),
    ).toBe('C:\\Users\\me\\AppData\\Local\\osu-replay-director\\library');
    expect(
      resolveDataDir({ platform: 'win32', env: { LOCALAPPDATA: 'D:\\' }, homedir: 'C:\\h' }),
    ).toBe('D:\\osu-replay-director\\library');
  });

  it('uses Application Support on macOS', () => {
    expect(resolveDataDir({ platform: 'darwin', env: {}, homedir: '/Users/me' })).toBe(
      '/Users/me/Library/Application Support/osu-replay-director/library',
    );
  });

  it('uses XDG_DATA_HOME on Linux, defaulting to ~/.local/share', () => {
    expect(
      resolveDataDir({ platform: 'linux', env: { XDG_DATA_HOME: '/data' }, homedir: '/home/me' }),
    ).toBe('/data/osu-replay-director/library');
    expect(resolveDataDir({ platform: 'linux', env: {}, homedir: '/home/me' })).toBe(
      '/home/me/.local/share/osu-replay-director/library',
    );
  });

  it('ignores a relative XDG_DATA_HOME, as the XDG specification requires', () => {
    expect(
      resolveDataDir({
        platform: 'linux',
        env: { XDG_DATA_HOME: 'relative' },
        homedir: '/home/me',
      }),
    ).toBe('/home/me/.local/share/osu-replay-director/library');
  });

  it('lets ORD_DATA_DIR override everything', () => {
    expect(
      resolveDataDir({
        platform: 'linux',
        env: { ORD_DATA_DIR: '/tmp/ord', XDG_DATA_HOME: '/data' },
        homedir: '/h',
      }),
    ).toBe('/tmp/ord');
    expect(
      resolveDataDir({ platform: 'win32', env: { ORD_DATA_DIR: 'D:\\ord' }, homedir: 'C:\\h' }),
    ).toBe('D:\\ord');
  });

  it('ignores an empty ORD_DATA_DIR', () => {
    expect(resolveDataDir({ platform: 'linux', env: { ORD_DATA_DIR: '' }, homedir: '/h' })).toBe(
      '/h/.local/share/osu-replay-director/library',
    );
  });

  it('always returns an absolute path for the current platform', () => {
    expect(path.isAbsolute(resolveDataDir({ env: { ORD_DATA_DIR: 'relative/dir' } }))).toBe(true);
  });
});

describe('dataPaths', () => {
  it('places songs, skins and the scratch folder inside the library folder', () => {
    const paths = dataPaths(path.resolve('lib'));
    expect(paths.songs).toBe(path.join(path.resolve('lib'), 'songs'));
    expect(paths.skins).toBe(path.join(path.resolve('lib'), 'skins'));
    expect(paths.scratch).toBe(path.join(path.resolve('lib'), '.ord-import-tmp'));
  });

  it('places the assets, projects and layout presets folders inside the library folder', () => {
    const paths = dataPaths(path.resolve('lib'));
    expect(paths.assets).toBe(path.join(path.resolve('lib'), 'assets'));
    expect(paths.projects).toBe(path.join(path.resolve('lib'), 'projects'));
    expect(paths.layoutPresets).toBe(path.join(path.resolve('lib'), 'layout-presets'));
  });
});

describe('resolveCacheDir', () => {
  it('uses LOCALAPPDATA on Windows', () => {
    expect(
      resolveCacheDir({
        platform: 'win32',
        env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
        homedir: 'C:\\Users\\me',
      }),
    ).toBe('C:\\Users\\me\\AppData\\Local\\osu-replay-director\\cache');
    expect(resolveCacheDir({ platform: 'win32', env: {}, homedir: 'C:\\Users\\me' })).toBe(
      'C:\\Users\\me\\AppData\\Local\\osu-replay-director\\cache',
    );
  });

  it('uses Library/Caches on macOS', () => {
    expect(resolveCacheDir({ platform: 'darwin', env: {}, homedir: '/Users/me' })).toBe(
      '/Users/me/Library/Caches/osu-replay-director',
    );
  });

  it('uses an absolute XDG_CACHE_HOME on Linux, defaulting to ~/.cache', () => {
    expect(
      resolveCacheDir({ platform: 'linux', env: { XDG_CACHE_HOME: '/c' }, homedir: '/home/me' }),
    ).toBe('/c/osu-replay-director');
    expect(
      resolveCacheDir({ platform: 'linux', env: { XDG_CACHE_HOME: 'rel' }, homedir: '/home/me' }),
    ).toBe('/home/me/.cache/osu-replay-director');
  });

  it('lets a non-empty ORD_CACHE_DIR override everything', () => {
    expect(
      resolveCacheDir({ platform: 'linux', env: { ORD_CACHE_DIR: '/tmp/c' }, homedir: '/h' }),
    ).toBe('/tmp/c');
    expect(resolveCacheDir({ platform: 'linux', env: { ORD_CACHE_DIR: '' }, homedir: '/h' })).toBe(
      '/h/.cache/osu-replay-director',
    );
  });
});
