import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAppPaths } from '../src/app-paths.ts';

describe('resolveAppPaths', () => {
  const resourcesPath = path.resolve('/opt/app/resources');
  const repoRoot = path.resolve('/home/me/osu-replay-director');

  it('reads from the resources folder when packaged', () => {
    expect(resolveAppPaths({ isPackaged: true, resourcesPath, repoRoot })).toEqual({
      webDist: path.join(resourcesPath, 'web'),
      builtinSkins: path.join(resourcesPath, 'builtin-skins'),
    });
  });

  it('reads from the packages when run from the repository', () => {
    expect(resolveAppPaths({ isPackaged: false, resourcesPath, repoRoot })).toEqual({
      webDist: path.join(repoRoot, 'packages', 'web', 'dist'),
      builtinSkins: path.join(repoRoot, 'packages', 'builtin-skin', 'skins'),
    });
  });
});
