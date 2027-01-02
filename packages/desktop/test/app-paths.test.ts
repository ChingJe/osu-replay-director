import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { developmentOverrides, isPackagedBuild, resolveAppPaths } from '../src/app/app-paths.ts';

describe('isPackagedBuild', () => {
  it('is packaged only when Electron says so and the app is not an argument', () => {
    expect(isPackagedBuild(true, undefined)).toBe(true);
    expect(isPackagedBuild(true, false)).toBe(true);
    // A renamed Electron executable running the repository's app folder.
    expect(isPackagedBuild(true, true)).toBe(false);
    expect(isPackagedBuild(false, true)).toBe(false);
    expect(isPackagedBuild(false, undefined)).toBe(false);
  });
});

describe('resolveAppPaths', () => {
  const resourcesPath = path.resolve('/opt/app/resources');
  const repoRoot = path.resolve('/home/me/osu-replay-director');
  const linux = { platform: 'linux', arch: 'x64', env: {} } as const;

  it('reads from the resources folder when packaged', () => {
    expect(resolveAppPaths({ isPackaged: true, resourcesPath, repoRoot, ...linux })).toEqual({
      webDist: path.join(resourcesPath, 'web'),
      builtinSkins: path.join(resourcesPath, 'builtin-skins'),
      builtinStyles: path.join(resourcesPath, 'builtin-styles'),
      samples: path.join(resourcesPath, 'samples'),
      helper: path.join(resourcesPath, 'helper', 'ord-helper'),
      icon: path.join(resourcesPath, 'icons', 'png', 'icon-256.png'),
    });
  });

  it('reads from the packages when run from the repository', () => {
    expect(resolveAppPaths({ isPackaged: false, resourcesPath, repoRoot, ...linux })).toEqual({
      webDist: path.join(repoRoot, 'packages', 'web', 'dist'),
      builtinSkins: path.join(repoRoot, 'packages', 'builtin-skin', 'skins'),
      builtinStyles: path.join(repoRoot, 'packages', 'builtin-skin', 'dist', 'styles'),
      samples: path.join(repoRoot, 'packages', 'builtin-skin', 'samples'),
      helper: path.join(repoRoot, 'helpers', 'ord-helper', 'dist', 'linux-x64', 'ord-helper'),
      icon: path.join(repoRoot, 'packages', 'desktop', 'assets', 'png', 'icon-256.png'),
    });
  });

  it('gives Windows the ICO icon', () => {
    const icon = (isPackaged: boolean) =>
      resolveAppPaths({ isPackaged, resourcesPath, repoRoot, platform: 'win32', arch: 'x64' }).icon;
    expect(icon(true)).toBe(path.join(resourcesPath, 'icons', 'icon.ico'));
    expect(icon(false)).toBe(path.join(repoRoot, 'packages', 'desktop', 'assets', 'icon.ico'));
  });

  it("names the helper build of the platform and Windows' executable", () => {
    const helper = (platform: NodeJS.Platform, arch: string, isPackaged = false) =>
      resolveAppPaths({ isPackaged, resourcesPath, repoRoot, platform, arch, env: {} }).helper;
    const dist = path.join(repoRoot, 'helpers', 'ord-helper', 'dist');
    expect(helper('win32', 'x64')).toBe(path.join(dist, 'win-x64', 'ord-helper.exe'));
    expect(helper('linux', 'x64')).toBe(path.join(dist, 'linux-x64', 'ord-helper'));
    expect(helper('win32', 'x64', true)).toBe(path.join(resourcesPath, 'helper', 'ord-helper.exe'));
    expect(helper('linux', 'ia32')).toBeNull();
    expect(helper('freebsd', 'x64')).toBeNull();
  });

  it('takes the helper from ORD_HELPER_PATH only when run from the repository', () => {
    const custom = path.resolve('/tmp/custom/ord-helper');
    const helper = (isPackaged: boolean) =>
      resolveAppPaths({
        isPackaged,
        resourcesPath,
        repoRoot,
        ...linux,
        env: { ORD_HELPER_PATH: custom },
      }).helper;
    expect(helper(false)).toBe(custom);
    expect(helper(true)).toBe(path.join(resourcesPath, 'helper', 'ord-helper'));
  });
});

describe('developmentOverrides', () => {
  const env = {
    ORD_DEV_SERVER_URL: 'http://localhost:5173',
    ORD_USER_DATA_DIR: '/tmp/user-data',
    ORD_VIDEO_DIR: '/tmp/videos',
  };

  it('reads the variables when run from the repository', () => {
    expect(developmentOverrides(false, env)).toEqual({
      devServerUrl: 'http://localhost:5173',
      userDataDir: '/tmp/user-data',
      videoDir: '/tmp/videos',
    });
    expect(developmentOverrides(false, {})).toEqual({
      devServerUrl: undefined,
      userDataDir: undefined,
      videoDir: undefined,
    });
  });

  it('ignores all of them in a packaged build', () => {
    expect(developmentOverrides(true, env)).toEqual({
      devServerUrl: undefined,
      userDataDir: undefined,
      videoDir: undefined,
    });
  });
});
